const net = require('net');

/**
 * 检查端口是否被占用
 * @param {number} port 要检查的端口号
 * @returns {Promise<boolean>} 如果端口可用返回true，被占用返回false
 */
function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        resolve(false); // 端口被占用
      } else {
        resolve(false); // 其他错误
      }
    });
    
    server.once('listening', () => {
      server.close();
      resolve(true); // 端口可用
    });
    
    server.listen(port);
  });
}

/**
 * 检查端口是否正在监听（被其他进程使用）
 * @param {number} port 要检查的端口号
 * @returns {Promise<boolean>} 如果端口正在监听返回true
 */
function isPortInUse(port) {
  return new Promise((resolve) => {
    const client = new net.Socket();
    
    client.once('connect', () => {
      client.destroy();
      resolve(true); // 端口正在监听
    });
    
    client.once('error', (err) => {
      if (err.code === 'ECONNREFUSED') {
        resolve(false); // 端口未监听
      } else {
        resolve(false); // 其他错误
      }
    });
    
    client.connect(port, '127.0.0.1');
  });
}

// 使用示例
async function checkPortStatus(port) {
  const available = await isPortAvailable(port);
  const inUse = await isPortInUse(port);
  
  console.log(`端口 ${port} 状态:`);
  console.log(`- 是否可用: ${available}`);
  console.log(`- 是否被占用: ${!available}`);
  console.log(`- 是否在监听: ${inUse}`);
  
  return { available, inUse };
}

// 测试
checkPortStatus(8099).then(console.log);