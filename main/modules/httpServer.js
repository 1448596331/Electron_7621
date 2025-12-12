/**
 * HTTP服务器模块 - 用于接收设备上传的录音文件
 * 优化版本：正确处理二进制文件上传
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const logger = require('./logger');
const  configManager = require('./configManager');

class HttpServer {
  constructor() {
    this.server = null;
    this.port = 8091; // 默认端口
    this.uploadDir = path.join(__dirname, '../../MicRecord'); // 上传文件存储目录
  }

  /**
   * 初始化HTTP服务器
   * @param {number} port - 服务器端口号
   * @returns {Promise<void>}
   */
  async initialize(port = 8099) {
    this.port = port;
    
    // 创建上传目录
    if (!fs.existsSync(this.uploadDir)) {
      fs.mkdirSync(this.uploadDir, { recursive: true });
      logger.info(`创建上传目录: ${this.uploadDir}`);
    }

    // 创建HTTP服务器
    this.server = http.createServer(this.handleRequest.bind(this));
    
    return new Promise((resolve, reject) => {
      this.server.listen(this.port, '0.0.0.0', async (err) => { // 监听所有网络接口
        if (err) {
          logger.error(`HTTP服务器启动失败: ${err.message}`);
          reject(err);
          return;
        }
      
        logger.info(`HTTP服务器已启动，监听端口: ${this.port}`);
        logger.info(`录音文件上传地址: http://${await configManager.getLocalIP()}:${this.port}/v2/iot/api/micRecordUpload`);
        resolve();
      });
    });
  }

  /**
   * 处理HTTP请求
   * @param {http.IncomingMessage} req 
   * @param {http.ServerResponse} res 
   */
  handleRequest(req, res) {
    // 设置CORS头
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    // 处理文件上传
    if (req.method === 'POST' && req.url === '/v2/iot/api/micRecordUpload') {
      this.handleFileUpload(req, res);
      return;
    }

    // 处理健康检查
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ 
        status: 'ok', 
        service: 'audio-upload-server',
        uploadDir: this.uploadDir
      }));
      return;
    }

    // 404处理
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  }

  /**
   * 处理文件上传 - 优化版本
   * @param {http.IncomingMessage} req 
   * @param {http.ServerResponse} res 
   */
  handleFileUpload(req, res) {
    const clientIP = req.socket.remoteAddress;
    logger.info(`收到文件上传请求 from ${clientIP}`);
    
    // 检查Content-Type
    const contentType = req.headers['content-type'];
    if (!contentType || !contentType.includes('multipart/form-data')) {
      logger.error(`无效的Content-Type: ${contentType}`);
      this.sendErrorResponse(res, 400, '无效的Content-Type，期望multipart/form-data');
      return;
    }

    // 获取boundary
    const boundary = this.getBoundary(contentType);
    if (!boundary) {
      logger.error(`无法从Content-Type中提取boundary: ${contentType}`);
      this.sendErrorResponse(res, 400, '无法解析boundary');
      return;
    }

    logger.debug(`解析到boundary: ${boundary}`);

    const buffers = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      buffers.push(chunk);
      totalBytes += chunk.length;
      logger.debug(`收到数据块: ${chunk.length} bytes, 总计: ${totalBytes} bytes`);
    });

    req.on('end', () => {
      logger.info(`上传数据接收完成，总大小: ${totalBytes} bytes`);
      
      try {
        const rawData = Buffer.concat(buffers);
        this.parseMultipartData(rawData, boundary, res);
      } catch (error) {
        logger.error(`数据处理失败: ${error.message}`);
        this.sendErrorResponse(res, 500, `数据处理失败: ${error.message}`);
      }
    });

    req.on('error', (error) => {
      logger.error(`请求处理错误: ${error.message}`);
      this.sendErrorResponse(res, 500, `请求处理失败: ${error.message}`);
    });
  }

  /**
   * 从Content-Type头中提取boundary
   */
  getBoundary(contentType) {
    const boundaryMatch = contentType.match(/boundary=([^;]+)/);
    return boundaryMatch ? boundaryMatch[1] : null;
  }

  /**
   * 解析multipart/form-data数据
   */
  parseMultipartData(rawData, boundary, res) {
    const boundaryBuffer = Buffer.from(`--${boundary}`);
    const endBoundaryBuffer = Buffer.from(`--${boundary}--`);
    
    let positions = [];
    let currentPos = 0;

    // 查找所有boundary位置
    while (currentPos < rawData.length) {
      const index = rawData.indexOf(boundaryBuffer, currentPos);
      if (index === -1) break;
      
      positions.push(index);
      currentPos = index + boundaryBuffer.length;
    }

    logger.debug(`找到 ${positions.length} 个boundary位置`);

    if (positions.length < 2) {
      throw new Error('无效的multipart数据，boundary数量不足');
    }

    let fileData = null;
    let fileName = 'record.mp3'; // 默认文件名
    let imei = 'unknown';

    // 解析每个部分
    for (let i = 0; i < positions.length - 1; i++) {
      const partStart = positions[i] + boundaryBuffer.length;
      const partEnd = positions[i + 1];
      
      if (partStart >= partEnd) continue;

      const partData = rawData.subarray(partStart, partEnd);
      const partString = partData.toString('utf-8');

      // 解析文件部分
      if (partString.includes('name="FormDataUploadFile"')) {
        const filenameMatch = partString.match(/filename="([^"]*)"/);
        if (filenameMatch && filenameMatch[1]) {
          fileName = filenameMatch[1] || 'record.mp3';
        }

        // 查找文件内容的起始位置
        const headerEnd = partData.indexOf(Buffer.from('\r\n\r\n'));
        if (headerEnd !== -1) {
          const fileStart = headerEnd + 4;
          // 文件内容结束位置（去掉最后的\r\n）
          const fileEnd = partData.length - 2;
          
          if (fileEnd > fileStart) {
            fileData = partData.subarray(fileStart, fileEnd);
            logger.debug(`提取文件数据: ${fileData.length} bytes, 文件名: ${fileName}`);
          }
        }
      }

      // 解析IMEI字段
      if (partString.includes('name="imei"')) {
        const imeiMatch = partString.match(/name="imei"\s*\r\n\r\n(\S+)\s*\r\n/);
        if (imeiMatch && imeiMatch[1]) {
          imei = imeiMatch[1].replace(/"/g, ''); // 移除可能的引号
          logger.debug(`提取IMEI: ${imei}`);
        }
      }
    }

    // 保存文件
    if (fileData && fileData.length > 0) {
      this.saveUploadedFile(fileData, fileName, imei, res);
    } else {
      logger.error('未找到有效的文件数据');
      this.sendErrorResponse(res, 400, '未找到有效的文件数据');
    }
  }

  /**
   * 保存上传的文件
   */
  saveUploadedFile(fileData, originalFileName, imei, res) {
    try {
      // 生成唯一文件名
      const timestamp = Date.now(); // 使用时间戳确保唯一性
      const fileExtension = path.extname(originalFileName) || '.mp3';  // 默认扩展名为.mp3
      const safeImei = imei.replace(/[^a-zA-Z0-9_-]/g, '_');
      const uniqueFileName = `${safeImei}_${timestamp}${fileExtension}`;
      const filePath = path.join(this.uploadDir, uniqueFileName);

      logger.info(`保存文件: ${uniqueFileName}, 原始名: ${originalFileName}, IMEI: ${imei}, 大小: ${fileData.length} bytes`);

      // 保存文件
      fs.writeFile(filePath, fileData, (err) => {
        if (err) {
          logger.error(`文件保存失败: ${err.message}`);
          this.sendErrorResponse(res, 500, `文件保存失败: ${err.message}`);
          return;
        }

        // 验证文件是否成功写入
        fs.stat(filePath, (statErr, stats) => {
          if (statErr) {
            logger.error(`文件验证失败: ${statErr.message}`);
            this.sendErrorResponse(res, 500, `文件验证失败: ${statErr.message}`);
            return;
          }

          logger.info(`文件保存成功: ${filePath} (${stats.size} bytes)`);
          
          // 发送成功响应
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ 
            success: true, 
            message: '文件上传成功',
            fileName: uniqueFileName,
            originalFileName: originalFileName,
            imei: imei,
            fileSize: stats.size,
            savedPath: filePath,
            timestamp: new Date().toISOString()
          }));
        });
      });

    } catch (error) {
      logger.error(`文件处理异常: ${error.message}`);
      this.sendErrorResponse(res, 500, `文件处理异常: ${error.message}`);
    }
  }

  /**
   * 发送错误响应
   */
  sendErrorResponse(res, statusCode, errorMessage) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ 
      success: false, 
      error: errorMessage 
    }));
  }

  /**
   * 停止HTTP服务器
   * @returns {Promise<void>}
   */
  async stop() {
    if (this.server) {
      return new Promise((resolve) => {
        this.server.close(() => {
          logger.info('HTTP服务器已停止');
          resolve();
        });
      });
    }
  }

    /**
   * 获取服务器状态
   * @returns {Object}
   */
  getStatus() {
    // 直接从配置管理器获取本地IP，确保返回最新配置
    const localIP = require('./configManager').getLocalIP();
    return {
      running: this.server !== null,
      port: this.port,
      uploadDir: this.uploadDir,
      uploadUrl: `http://${localIP}:${this.port}/v2/iot/api/micRecordUpload`
    };
  }

  /**
   * 获取已上传的文件列表
   * @returns {Array}
   */
  getFileList() {
    try {
      if (!fs.existsSync(this.uploadDir)) {
        return [];
      }
      
      const files = fs.readdirSync(this.uploadDir)
        .map(file => {
          const filePath = path.join(this.uploadDir, file);
          const stats = fs.statSync(filePath);
          return {
            name: file,
            path: filePath,
            size: stats.size,
            modified: stats.mtime
          };
        })
        .sort((a, b) => b.modified - a.modified);
      
      return files;
    } catch (error) {
      logger.error(`获取文件列表失败: ${error.message}`);
      return [];
    }
  }
}

module.exports = HttpServer;