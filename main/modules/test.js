const HttpServer = require('./httpServer'); // 导入HTTP服务器模块


async function startServer() {
  const server = new HttpServer();
  
  try {
    await server.initialize(8099);
    console.log('服务器状态:', server.getStatus());
    
    // 获取文件列表
    console.log('已上传文件:', server.getFileList());
    
  } catch (error) {
    console.error('服务器启动失败:', error);
  }
}

// 优雅关闭
process.on('SIGINT', async () => {
  console.log('正在关闭服务器...');
  await server.stop();
  process.exit(0);
});

startServer();