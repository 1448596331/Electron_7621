//文件功能：封装 TCP 通信检测逻辑
const net = require('net');
const { exec } = require('child_process');
const logger = require('./logger');

// 检测TCP连接
function checkTcp(ip, port) {
  return new Promise((resolve) => {
    // 先进行ICMP ping测试作为前置检测
    pingTest(ip).then(pingSuccess => {
      if (!pingSuccess) {
        // 如果ping不通，直接返回false
        resolve(false);
        return;
      }
      
      // 如果ping通了，再进行TCP连接测试
      const socket = new net.Socket();
      const timeout = 1000; // 修正为1秒超时（与注释一致）

      const timer = setTimeout(() => {
        socket.destroy();
        resolve(false); // 超时失败
      }, timeout);

      socket.connect(port, ip, () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(true); // 连接成功
      });

      socket.on('error', () => {
        clearTimeout(timer);
        resolve(false); // 连接失败
      });
    });
  });
}

// ICMP ping测试
function pingTest(ip) {
  return new Promise((resolve) => {
    // Windows系统使用不同的ping命令参数
    const pingCommand = process.platform === 'win32' 
      ? `ping -n 1 -w 500 ${ip}` 
      : `ping -c 1 -W 0.5 ${ip}`;
    
    exec(pingCommand, (error, stdout) => {
      // Windows系统通过检查输出中是否包含"TTL="来判断ping是否成功
      if (process.platform === 'win32') {
        resolve(stdout.includes('TTL='));
      } else {
        // Linux/Mac通过检查错误码判断
        resolve(!error);
      }
    });
  });
}

// 发送TCP消息并获取响应（带超时）
function sendTcpMessage(ip, port, message) {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    const timeout = 5000; // 5秒超时
    let response = '';

    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('获取设备信息超时'));
    }, timeout);

    socket.connect(port, ip, () => {
      socket.write(JSON.stringify(message));
    });

    socket.on('data', (data) => {
      response += data.toString();
      try {
        // 尝试解析JSON响应
        const parsedResponse = JSON.parse(response);
        clearTimeout(timer);
        socket.destroy();
        resolve(parsedResponse);
      } catch (error) {
        // 不完整的JSON，继续等待数据
      }
    });

    socket.on('error', (err) => {
      clearTimeout(timer);
      socket.destroy();
      reject(new Error(`发送消息失败: ${err.message}`));
    });

    socket.on('close', () => {
      clearTimeout(timer);
      if (!response) {
        reject(new Error('未收到设备响应'));
      }
    });
  });
}

// 发送十六进制指令并获取响应（直接发送字符串，与Python代码一致）
function sendHexCommand(ip, port, hexCommand, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let responseData = '';
    let responseReceived = false;

    const timer = setTimeout(() => {
      if (!responseReceived) {
        socket.destroy();
        reject(new Error(`获取设备响应超时（${timeout}ms）`));
      }
    }, timeout);

    socket.connect(port, ip, () => {
      // 直接发送字符串，与Python代码一致
      logger.debug(`发送指令到 ${ip}:${port}: ${hexCommand}`);
      socket.write(hexCommand);
    });

    socket.on('data', (data) => {
      responseData += data.toString();
      responseReceived = true;
      
      // 简单的响应处理：收到数据即认为成功
      clearTimeout(timer);
      socket.destroy();
      resolve(responseData);
    });

    socket.on('error', (err) => {
      clearTimeout(timer);
      socket.destroy();
      reject(new Error(`发送指令失败: ${err.message}`));
    });

    socket.on('close', () => {
      clearTimeout(timer);
      if (!responseReceived) {
        reject(new Error('连接已关闭，未收到设备响应'));
      }
    });
  });
}

// 增强TCP连接检查（支持并发）
async function checkTcp(ip, port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const timeout = 2000;

    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeout);

    socket.connect(port, ip, () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(true);
    });

    socket.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

module.exports = {
  checkTcp,
  sendTcpMessage,
  sendHexCommand
};