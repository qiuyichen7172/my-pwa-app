// 本地同步服务器
// 用于存储和同步PWA应用的数据

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'sync-data.json');

// 中间件
app.use(cors());
app.use(express.json({ limit: '100mb' })); // 请求体上限（高清图 base64 体积大，10mb 容易超限）

// 静态文件服务 - 提供HTML、CSS、JS等静态资源
app.use(express.static(path.join(__dirname), {
    // 为静态资源添加缓存控制头
    setHeaders: (res, path) => {
        // 所有文件都设置严格的缓存控制
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        
        // 添加ETag，帮助浏览器验证资源是否更新
        res.setHeader('ETag', `"${Date.now()}-${Math.random().toString(36).substr(2, 9)}"`);
    }
}));

// 添加缓存控制中间件
app.use((req, res, next) => {
    // 设置全局缓存控制头
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
});

// 初始化数据文件 - 只在服务器启动时调用一次
function initDataFile() {
    try {
        if (!fs.existsSync(DATA_FILE)) {
            const initialData = {
                notes: [],
                albums: [],
                devices: [],
                deletedNotes: [],
                goals: [],
                checkins: [],
                lastUpdate: new Date().toISOString()
            };
            fs.writeFileSync(DATA_FILE, JSON.stringify(initialData, null, 2));
            console.log('[initDataFile] 初始化数据文件成功:', DATA_FILE);
            return initialData;
        } else {
            // 读取现有数据
            const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
            
            // 确保所有必要字段存在
            const normalizedData = {
                notes: Array.isArray(data.notes) ? data.notes : [],
                albums: Array.isArray(data.albums) ? data.albums : [],
                devices: Array.isArray(data.devices) ? data.devices : [],
                deletedNotes: Array.isArray(data.deletedNotes) ? data.deletedNotes : [],
                goals: Array.isArray(data.goals) ? data.goals : [],
                checkins: Array.isArray(data.checkins) ? data.checkins : [],
                lastUpdate: data.lastUpdate || new Date().toISOString()
            };
            
            // 只有在数据有变化时才写入文件
            if (JSON.stringify(data) !== JSON.stringify(normalizedData)) {
                fs.writeFileSync(DATA_FILE, JSON.stringify(normalizedData, null, 2));
                console.log('[initDataFile] 数据文件已标准化');
            }
            
            return normalizedData;
        }
    } catch (error) {
        console.error('[initDataFile] 处理数据文件失败:', error);
        // 返回默认数据结构
        return {
            notes: [],
            albums: [],
            devices: [],
            deletedNotes: [],
            goals: [],
            checkins: [],
            lastUpdate: new Date().toISOString()
        };
    }
}

// 读取数据文件 - 用于API端点
function readDataFile() {
    try {
        const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        return {
            notes: Array.isArray(data.notes) ? data.notes : [],
            albums: Array.isArray(data.albums) ? data.albums : [],
            devices: Array.isArray(data.devices) ? data.devices : [],
            deletedNotes: Array.isArray(data.deletedNotes) ? data.deletedNotes : [],
            goals: Array.isArray(data.goals) ? data.goals : [],
            checkins: Array.isArray(data.checkins) ? data.checkins : [],
            lastUpdate: data.lastUpdate || new Date().toISOString()
        };
    } catch (error) {
        console.error('[readDataFile] 读取数据失败:', error);
        return {
            notes: [],
            albums: [],
            devices: [],
            deletedNotes: [],
            goals: [],
            checkins: [],
            lastUpdate: new Date().toISOString()
        };
    }
}

// 写入数据文件 - 用于API端点
function writeDataFile(data) {
    try {
        const normalizedData = {
            notes: Array.isArray(data.notes) ? data.notes : [],
            albums: Array.isArray(data.albums) ? data.albums : [],
            devices: Array.isArray(data.devices) ? data.devices : [],
            deletedNotes: Array.isArray(data.deletedNotes) ? data.deletedNotes : [],
            goals: Array.isArray(data.goals) ? data.goals : [],
            checkins: Array.isArray(data.checkins) ? data.checkins : [],
            lastUpdate: new Date().toISOString()
        };
        
        fs.writeFileSync(DATA_FILE, JSON.stringify(normalizedData, null, 2));
        return true;
    } catch (error) {
        console.error('[writeDataFile] 写入数据失败:', error);
        return false;
    }
}

// 按 id 合并记录（时间戳优先），墓碑保留 30 天后清理
function mergeRecordsById(existing, incoming, timeField) {
    const merged = new Map();
    
    (Array.isArray(existing) ? existing : []).forEach(item => {
        if (item && item.id) merged.set(item.id, item);
    });
    
    (Array.isArray(incoming) ? incoming : []).forEach(item => {
        if (!item || !item.id) return;
        const current = merged.get(item.id);
        const itemTime = item.deleted && item.deletedAt
            ? new Date(item.deletedAt).getTime()
            : new Date(item[timeField] || item.createdAt || 0).getTime();
        const currentTime = current
            ? (current.deleted && current.deletedAt
                ? new Date(current.deletedAt).getTime()
                : new Date(current[timeField] || current.createdAt || 0).getTime())
            : -1;
        if (!current || itemTime > currentTime) {
            merged.set(item.id, item);
        }
    });
    
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return Array.from(merged.values()).filter(item => {
        if (item.deleted && item.deletedAt) {
            return new Date(item.deletedAt).getTime() > thirtyDaysAgo;
        }
        return true;
    });
}

// 健康检查端点
app.get('/ping', (req, res) => {
    console.log('[ping] 收到健康检查请求');
    res.json({ 
        status: 'ok', 
        timestamp: new Date().toISOString(),
        message: '本地同步服务器正在运行'
    });
});

// 获取最新数据端点
app.get('/data', (req, res) => {
    console.log('[get-data] 收到获取数据请求');
    
    try {
        const data = readDataFile();
        console.log(`[get-data] 返回数据：${data.notes?.length} 条笔记，${data.albums?.length} 个相册`);
        res.json(data);
    } catch (error) {
        console.error('[get-data] 读取数据文件失败:', error);
        res.status(500).json({ 
            error: '读取数据失败',
            message: '无法读取数据文件，请检查服务器状态' 
        });
    }
});

// 同步数据端点
app.post('/sync', (req, res) => {
    console.log('[sync] 收到同步请求');
    
    const { queue, deviceId } = req.body;
    
    // 验证请求数据
    if (!queue || !Array.isArray(queue)) {
        console.error('[sync] 无效的同步队列');
        return res.status(400).json({ 
            error: '无效的同步队列',
            message: '请提供有效的同步队列' 
        });
    }
    
    if (!deviceId) {
        console.error('[sync] 缺少设备ID');
        return res.status(400).json({ 
            error: '缺少设备ID',
            message: '请提供有效的设备ID' 
        });
    }
    
    console.log(`[sync] 处理来自设备 ${deviceId} 的 ${queue.length} 条同步记录`);
    
    try {
        // 读取现有数据
        const data = readDataFile();
        
        // 处理同步队列
        let processedCount = 0;
        queue.forEach(item => {
            try {
                processSyncItem(data, item, deviceId);
                processedCount++;
            } catch (error) {
                console.error(`[sync] 处理同步记录失败 (${item.id}):`, error);
            }
        });
        
        // 更新最后更新时间
        data.lastUpdate = new Date().toISOString();
        
        // 保存数据
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        
        console.log(`[sync] 同步完成，成功处理 ${processedCount} 条记录`);
        res.json({ 
            success: true, 
            message: `处理了${processedCount}条同步记录`,
            lastUpdate: data.lastUpdate,
            totalProcessed: processedCount
        });
    } catch (error) {
        console.error('[sync] 同步处理失败:', error);
        res.status(500).json({ 
            error: '同步处理失败',
            message: '处理同步数据时发生错误' 
        });
    }
});

// 处理单条同步记录
function processSyncItem(data, item, deviceId) {
    const { id, type, dataType, data: itemData, timestamp } = item;
    
    console.log(`[processSyncItem] 处理记录: ${type} ${dataType} ${itemData.id}`);
    
    // 确保数据类型存在
    if (!data[dataType]) {
        data[dataType] = [];
    }
    
    if (dataType === 'note') {
        processNoteSync(data, item, deviceId);
    } else if (dataType === 'album') {
        processAlbumSync(data, item, deviceId);
    } else {
        console.warn(`[processSyncItem] 未知的数据类型: ${dataType}`);
    }
}

// 处理笔记同步
function processNoteSync(data, item, deviceId) {
    const { type, data: note } = item;
    
    if (type === 'add' || type === 'update') {
        // 查找现有笔记
        const existingIndex = data.notes.findIndex(n => n.id === note.id);
        
        if (existingIndex !== -1) {
            // 现有笔记，按时间戳更新
            const existingNote = data.notes[existingIndex];
            const existingTime = new Date(existingNote.updatedAt || existingNote.createdAt);
            const newTime = new Date(note.updatedAt || note.createdAt);
            
            if (newTime > existingTime) {
                console.log(`[processNoteSync] 更新笔记: ${note.id}`);
                data.notes[existingIndex] = note;
            } else {
                console.log(`[processNoteSync] 跳过旧笔记: ${note.id}`);
            }
        } else {
            // 新笔记，直接添加
            console.log(`[processNoteSync] 添加新笔记: ${note.id}`);
            data.notes.push(note);
        }
    } else if (type === 'delete') {
        // 删除笔记
        console.log(`[processNoteSync] 删除笔记: ${note.id}`);
        data.notes = data.notes.filter(n => n.id !== note.id);
    }
}

// 处理相册同步
function processAlbumSync(data, item, deviceId) {
    const { type, data: album } = item;
    
    if (type === 'add' || type === 'update') {
        // 查找现有相册
        const existingIndex = data.albums.findIndex(a => a.id === album.id);
        
        if (existingIndex !== -1) {
            // 现有相册，按时间戳更新
            const existingAlbum = data.albums[existingIndex];
            const existingTime = new Date(existingAlbum.updatedAt || existingAlbum.createdAt);
            const newTime = new Date(album.updatedAt || album.createdAt);
            
            if (newTime > existingTime) {
                console.log(`[processAlbumSync] 更新相册: ${album.id}，媒体文件数: ${album.media?.length || 0}`);
                data.albums[existingIndex] = album;
            } else {
                console.log(`[processAlbumSync] 跳过旧相册: ${album.id}`);
            }
        } else {
            // 新相册，直接添加
            console.log(`[processAlbumSync] 添加新相册: ${album.id}`);
            data.albums.push(album);
        }
    } else if (type === 'delete') {
        // 删除相册
        console.log(`[processAlbumSync] 删除相册: ${album.id}`);
        data.albums = data.albums.filter(a => a.id !== album.id);
    }
}

// API端点 - 获取所有计划目标
app.get('/goals.json', (req, res) => {
    console.log('[GET /goals.json] 收到获取计划目标请求');
    try {
        const data = readDataFile();
        res.json(data.goals || []);
        console.log(`[GET /goals.json] 返回 ${data.goals?.length || 0} 条目标`);
    } catch (error) {
        console.error('[GET /goals.json] 读取数据失败:', error);
        res.status(500).json({ error: '读取数据失败', message: '无法读取计划目标' });
    }
});

// API端点 - 合并计划目标（按 id + updatedAt，支持删除墓碑）
app.put('/goals.json', (req, res) => {
    console.log('[PUT /goals.json] 收到同步计划目标请求');
    const incoming = req.body || [];
    if (!Array.isArray(incoming)) {
        return res.status(400).json({ error: '无效的数据格式', message: '目标数据必须是数组格式' });
    }
    try {
        const data = readDataFile();
        const before = (data.goals || []).length;
        data.goals = mergeRecordsById(data.goals, incoming, 'updatedAt');
        const success = writeDataFile(data);
        if (success) {
            console.log(`[PUT /goals.json] 合并成功，共 ${data.goals.length} 条目标`);
            res.json({ success: true, message: `同步了${incoming.length}条目标`, totalGoals: data.goals.length, added: data.goals.length - before });
        } else {
            res.status(500).json({ error: '保存数据失败', message: '无法保存计划目标' });
        }
    } catch (error) {
        console.error('[PUT /goals.json] 同步失败:', error);
        res.status(500).json({ error: '同步失败', message: '处理目标数据时发生错误' });
    }
});

// API端点 - 获取所有打卡记录
app.get('/checkins.json', (req, res) => {
    console.log('[GET /checkins.json] 收到获取打卡记录请求');
    try {
        const data = readDataFile();
        res.json(data.checkins || []);
        console.log(`[GET /checkins.json] 返回 ${data.checkins?.length || 0} 条打卡记录`);
    } catch (error) {
        console.error('[GET /checkins.json] 读取数据失败:', error);
        res.status(500).json({ error: '读取数据失败', message: '无法读取打卡记录' });
    }
});

// API端点 - 合并打卡记录（按 id + createdAt，支持删除墓碑）
app.put('/checkins.json', (req, res) => {
    console.log('[PUT /checkins.json] 收到同步打卡记录请求');
    const incoming = req.body || [];
    if (!Array.isArray(incoming)) {
        return res.status(400).json({ error: '无效的数据格式', message: '打卡记录必须是数组格式' });
    }
    try {
        const data = readDataFile();
        const before = (data.checkins || []).length;
        data.checkins = mergeRecordsById(data.checkins, incoming, 'createdAt');
        const success = writeDataFile(data);
        if (success) {
            console.log(`[PUT /checkins.json] 合并成功，共 ${data.checkins.length} 条打卡记录`);
            res.json({ success: true, message: `同步了${incoming.length}条打卡记录`, totalCheckins: data.checkins.length, added: data.checkins.length - before });
        } else {
            res.status(500).json({ error: '保存数据失败', message: '无法保存打卡记录' });
        }
    } catch (error) {
        console.error('[PUT /checkins.json] 同步失败:', error);
        res.status(500).json({ error: '同步失败', message: '处理打卡数据时发生错误' });
    }
});

// API端点 - 获取所有笔记
app.get('/notes.json', (req, res) => {
    console.log('[GET /notes.json] 收到获取所有笔记请求');
    
    try {
        const data = readDataFile();
        res.json(data.notes || []);
        console.log(`[GET /notes.json] 返回 ${data.notes?.length || 0} 条笔记`);
    } catch (error) {
        console.error('[GET /notes.json] 读取数据失败:', error);
        res.status(500).json({ 
            error: '读取数据失败',
            message: '无法读取笔记数据' 
        });
    }
});

// API端点 - 保存所有笔记
app.put('/notes.json', (req, res) => {
    console.log('[PUT /notes.json] 收到保存所有笔记请求');
    
    const notes = req.body || [];
    
    if (!Array.isArray(notes)) {
        console.error('[PUT /notes.json] 无效的笔记数据格式');
        return res.status(400).json({ 
            error: '无效的数据格式',
            message: '笔记数据必须是数组格式' 
        });
    }
    
    try {
        // 读取现有数据
        const data = readDataFile();
        
        // 更新笔记数据
        data.notes = notes;
        
        // 保存数据
        const success = writeDataFile(data);
        
        if (success) {
            console.log(`[PUT /notes.json] 保存成功，共 ${notes.length} 条笔记`);
            res.json({ 
                success: true, 
                message: `保存了${notes.length}条笔记`,
                lastUpdate: data.lastUpdate,
                totalNotes: notes.length
            });
        } else {
            console.error('[PUT /notes.json] 保存数据失败');
            res.status(500).json({ 
                error: '保存数据失败',
                message: '无法保存笔记数据' 
            });
        }
    } catch (error) {
        console.error('[PUT /notes.json] 保存数据失败:', error);
        res.status(500).json({ 
            error: '保存数据失败',
            message: '无法保存笔记数据' 
        });
    }
});

// API端点 - 获取单个笔记详情
app.get('/notes/:noteId', (req, res) => {
    console.log(`[GET /notes/:noteId] 收到获取笔记详情请求: ${req.params.noteId}`);
    
    const noteId = req.params.noteId;
    
    if (!noteId) {
        return res.status(400).json({ 
            error: '参数缺失',
            message: '请提供笔记ID' 
        });
    }
    
    try {
        // 读取现有数据
        const data = readDataFile();
        
        // 查找笔记
        const note = data.notes?.find(note => note.id === noteId);
        
        if (!note) {
            return res.status(404).json({ 
                error: '笔记不存在',
                message: `找不到ID为 ${noteId} 的笔记` 
            });
        }
        
        console.log(`[GET /notes/:noteId] 成功获取笔记详情: ${noteId}`);
        res.json(note);
    } catch (error) {
        console.error('[GET /notes/:noteId] 获取笔记详情失败:', error);
        res.status(500).json({ 
            error: '获取笔记详情失败',
            message: '无法获取笔记数据' 
        });
    }
});

// API端点 - 删除服务器上的笔记
app.delete('/notes/:noteId', (req, res) => {
    console.log(`[DELETE /notes/:noteId] 收到删除笔记请求: ${req.params.noteId}`);
    
    const noteId = req.params.noteId;
    
    if (!noteId) {
        return res.status(400).json({ 
            error: '参数缺失',
            message: '请提供笔记ID' 
        });
    }
    
    try {
        // 读取现有数据
        const data = readDataFile();
        
        // 过滤掉要删除的笔记
        const originalCount = data.notes?.length || 0;
        data.notes = data.notes?.filter(note => note.id !== noteId) || [];
        const newCount = data.notes.length;
        
        // 检查是否已存在，避免重复添加
        const existingIndex = data.deletedNotes.findIndex(item => item.id === noteId);
        if (existingIndex === -1) {
            data.deletedNotes.push({
                id: noteId,
                deletedAt: new Date().toISOString()
            });
        }
        
        // 保存数据
        const success = writeDataFile(data);
        
        if (success) {
            console.log(`[DELETE /notes/:noteId] 删除成功，删除了 ${originalCount - newCount} 条笔记，已添加到删除记录`);
            res.json({ 
                success: true, 
                message: `成功删除笔记: ${noteId}`,
                lastUpdate: data.lastUpdate,
                totalNotes: newCount,
                deletedCount: originalCount - newCount,
                deletedNotesCount: data.deletedNotes.length
            });
        } else {
            console.error('[DELETE /notes/:noteId] 删除数据失败');
            res.status(500).json({ 
                error: '删除数据失败',
                message: '无法删除笔记数据' 
            });
        }
    } catch (error) {
        console.error('[DELETE /notes/:noteId] 删除数据失败:', error);
        res.status(500).json({ 
            error: '删除数据失败',
            message: '无法删除笔记数据' 
        });
    }
});



// API端点 - 获取已删除笔记列表
app.get('/deleted-notes.json', (req, res) => {
    console.log('[GET /deleted-notes.json] 收到获取已删除笔记列表请求');
    
    try {
        const data = readDataFile();
        res.json(data.deletedNotes || []);
        console.log(`[GET /deleted-notes.json] 返回 ${data.deletedNotes?.length || 0} 条删除记录`);
    } catch (error) {
        console.error('[GET /deleted-notes.json] 读取数据失败:', error);
        res.status(500).json({ 
            error: '读取数据失败',
            message: '无法读取删除记录' 
        });
    }
});

// API端点 - 同步已删除笔记列表
app.put('/deleted-notes.json', (req, res) => {
    console.log('[PUT /deleted-notes.json] 收到同步已删除笔记列表请求');
    
    const deletedNotes = req.body || [];
    
    if (!Array.isArray(deletedNotes)) {
        console.error('[PUT /deleted-notes.json] 无效的删除记录格式');
        return res.status(400).json({ 
            error: '无效的数据格式',
            message: '删除记录必须是数组格式' 
        });
    }
    
    try {
        // 读取现有数据
        const data = readDataFile();
        
        // 合并删除记录（去重）
        const existingIds = new Set(data.deletedNotes.map(item => item.id));
        deletedNotes.forEach(item => {
            if (!existingIds.has(item.id)) {
                data.deletedNotes.push(item);
                existingIds.add(item.id);
            }
        });
        
        // 自动清理：删除超过30天的删除记录
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const beforeClean = data.deletedNotes.length;
        data.deletedNotes = data.deletedNotes.filter(item => {
            return new Date(item.deletedAt) > thirtyDaysAgo;
        });
        const afterClean = data.deletedNotes.length;
        
        if (beforeClean !== afterClean) {
            console.log(`[PUT /deleted-notes.json] 自动清理了 ${beforeClean - afterClean} 条过期删除记录`);
        }
        
        // 保存数据
        const success = writeDataFile(data);
        
        if (success) {
            console.log(`[PUT /deleted-notes.json] 同步成功，共 ${data.deletedNotes.length} 条删除记录`);
            res.json({ 
                success: true, 
                message: `同步了${deletedNotes.length}条删除记录`,
                lastUpdate: data.lastUpdate,
                totalDeletedNotes: data.deletedNotes.length,
                cleanedCount: beforeClean - afterClean
            });
        } else {
            console.error('[PUT /deleted-notes.json] 同步失败');
            res.status(500).json({ 
                error: '同步失败',
                message: '无法同步删除记录' 
            });
        }
    } catch (error) {
        console.error('[PUT /deleted-notes.json] 同步失败:', error);
        res.status(500).json({ 
            error: '同步失败',
            message: '无法同步删除记录' 
        });
    }
});



// API端点 - 上传图片（base64）
app.post('/upload', (req, res) => {
    console.log('[POST /upload] 收到图片上传请求');
    
    const { filename, data } = req.body;
    
    if (!filename || !data) {
        console.error('[POST /upload] 缺少文件名或图片数据');
        return res.status(400).json({ 
            error: '参数缺失',
            message: '请提供文件名和图片数据' 
        });
    }
    
    try {
        // 创建uploads目录（如果不存在）
        const uploadsDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadsDir)) {
            fs.mkdirSync(uploadsDir, { recursive: true });
            console.log('[POST /upload] 创建uploads目录');
        }
        
        // 从base64数据中提取二进制数据
        const base64Data = data.replace(/^data:image\/(png|jpg|jpeg);base64,/, '');
        const binaryData = Buffer.from(base64Data, 'base64');
        
        // 生成唯一文件名
        const uniqueFilename = `${Date.now()}-${filename}`;
        const filePath = path.join(uploadsDir, uniqueFilename);
        
        // 保存文件
        fs.writeFileSync(filePath, binaryData);
        
        console.log('[POST /upload] 图片上传成功:', uniqueFilename);
        
        // 返回访问URL
        res.json({ 
            success: true, 
            message: '图片上传成功',
            filename: uniqueFilename,
            url: `${req.protocol}://${req.get('host')}/uploads/${uniqueFilename}`
        });
    } catch (error) {
        console.error('[POST /upload] 图片上传失败:', error);
        res.status(500).json({ 
            error: '上传失败',
            message: '无法上传图片' 
        });
    }
});

// 静态文件服务 - 提供uploads目录下的文件
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// 启动服务器
app.listen(PORT, () => {
    console.log('=' .repeat(60));
    console.log('本地同步服务器已启动');
    console.log(`服务地址: http://localhost:${PORT}`);
    console.log('=' .repeat(60));
    console.log('可用端点:');
    console.log(`  GET  http://localhost:${PORT}/ping       - 健康检查`);
    console.log(`  GET  http://localhost:${PORT}/data       - 获取所有数据`);
    console.log(`  POST http://localhost:${PORT}/sync       - 同步数据`);
    console.log(`  GET  http://localhost:${PORT}/notes.json - 获取所有笔记`);
    console.log(`  PUT  http://localhost:${PORT}/notes.json - 保存所有笔记`);
    console.log(`  GET  http://localhost:${PORT}/goals.json - 获取计划目标`);
    console.log(`  PUT  http://localhost:${PORT}/goals.json - 同步计划目标`);
    console.log(`  GET  http://localhost:${PORT}/checkins.json - 获取打卡记录`);
    console.log(`  PUT  http://localhost:${PORT}/checkins.json - 同步打卡记录`);
    console.log(`  POST http://localhost:${PORT}/upload     - 上传图片（base64）`);
    console.log('=' .repeat(60));
    console.log('使用说明:');
    console.log('1. 启动服务器: node server.js');
    console.log('2. 使用Ngrok进行内网穿透: ngrok http 3000');
    console.log('3. 在PWA应用中配置Ngrok生成的URL');
    console.log('4. 应用将自动检测并同步数据');
    console.log('=' .repeat(60));
    console.log('数据文件:', DATA_FILE);
    console.log('上传目录:', path.join(__dirname, 'uploads'));
    console.log('=' .repeat(60));
    
    // 初始化数据文件
    initDataFile();
});

// 处理未捕获的异常
process.on('uncaughtException', (error) => {
    console.error('[uncaughtException] 发生未捕获的异常:', error);
    process.exit(1);
});

// 处理未处理的Promise拒绝
process.on('unhandledRejection', (reason, promise) => {
    console.error('[unhandledRejection] 发生未处理的Promise拒绝:', reason);
});
