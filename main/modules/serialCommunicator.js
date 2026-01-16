// 文件功能：封装串口通信逻辑
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const logger = require('./logger');

// 全局串口实例
let serialPort = null;
let parser = null;
let isSerialPortConnected = false;

// 初始化时注册配置更改监听器；如果串口配置更改，重新初始化串口（485串口配置立即生效）
const configManager = require('./configManager');
configManager.onConfigChange('rs485_port', async (newPort, oldPort) => {
  logger.info(`串口配置已更改: 从 ${oldPort} 更改为 ${newPort}`);
  
  // 如果串口已连接，关闭并重新初始化
  if (serialPort && serialPort.isOpen) {
    logger.info('正在重新初始化串口连接...');
    try {
      await closeSerialPort();
      await initializeSerialPort();
      logger.info('串口连接已重新初始化');
    } catch (error) {
      logger.error(`重新初始化串口失败: ${error.message}`);
    }
  }
});

/**
 * 初始化串口连接
 * @param {string|number} portOrBaudRate - 端口名或波特率
 * @param {number} [baudRate=9600] - 波特率，默认9600
 * @returns {Promise<boolean>} 连接是否成功
 */
async function initializeSerialPort(portOrBaudRate, baudRate = 9600) {
  try {
    // 从配置管理器获取RS485端口配置
    const configManager = require('./configManager');
    
    // 处理参数，保持向后兼容性
    let portName;
    if (typeof portOrBaudRate === 'string') {
      // 新的调用方式：initializeSerialPort(portName, baudRate)
      portName = portOrBaudRate;
    } else if (typeof portOrBaudRate === 'number') {
      // 旧的调用方式：initializeSerialPort(baudRate)
      baudRate = portOrBaudRate;
      portName = await configManager.getSerialPortName();
    } else {
      // 默认情况：使用配置管理器获取端口名，使用默认波特率
      portName = await configManager.getSerialPortName();
    }
    
    console.log('初始化串口连接，端口:', portName, '波特率:', baudRate);
    
    // 检查端口是否配置
    if (!portName) {
      const errorMsg = 'RS485端口未配置，请先配置RS485串口';
      logger.error(errorMsg);
      throw new Error(errorMsg);
    }
    
    // 如果串口已连接，先等待它完全关闭
    if (serialPort && serialPort.isOpen) {
      await closeSerialPort();
    }
    
    // 创建新的串口实例
    return new Promise((resolve, reject) => {
      try {
        serialPort = new SerialPort({
          path: portName,
          baudRate: baudRate,
          dataBits: 8,
          stopBits: 1,
          parity: 'none'
        });
        
        // 移除ReadlineParser，直接监听原始数据
        parser = null;
        
        // 设置事件监听
        serialPort.on('open', () => {
          logger.info(`串口 ${portName} 连接成功，波特率: ${baudRate}`);
          isSerialPortConnected = true;
          resolve(true);
        });
        
        serialPort.on('error', (err) => {
          logger.error(`串口 ${portName} 连接失败: ${err.message}`);
          isSerialPortConnected = false;
          reject(new Error(`串口连接失败: ${err.message}`));
        });
        
        serialPort.on('close', () => {
          logger.info(`串口 ${portName} 已关闭`);
          isSerialPortConnected = false;
        });
        
        // 移除全局的data事件监听器，避免与sendSerialCommand中的临时监听器冲突
      } catch (error) {
        console.error('创建串口实例失败:', error);
        isSerialPortConnected = false;
        reject(error);
      }
    });
  } catch (error) {
    console.error('初始化串口连接失败:', error);
    isSerialPortConnected = false;
    throw error;
  }
}

/**
 * 发送串口指令（与串口工具保持一致，不加回车换行）
 * @param {string} command - 要发送的指令字符串
 * @param {number} timeout - 超时时间（毫秒）
 * @returns {Promise<string>} 响应数据
 */
async function sendSerialCommand(command, timeout = 5000) {
  return new Promise((resolve, reject) => {
    if (!serialPort || !serialPort.isOpen) {
      reject(new Error('串口未连接，请先初始化串口'));
      return;
    }

    let responseReceived = false;
    let responseData = '';

    // 设置超时定时器
    const timer = setTimeout(() => {
      if (!responseReceived) {
        serialPort.removeListener('data', dataHandler);
        logger.error(`串口响应超时（${timeout}ms），未收到任何响应数据`);
        reject(new Error(`串口响应超时（${timeout}ms）`));
      }
    }, timeout);

    // 监听数据接收（直接监听原始数据）
    const dataHandler = (data) => {
      // 以ASCII码形式显示返回数据
      const asciiData = data.toString();
      const hexData = data.toString('hex');
      
      logger.debug(`收到原始串口数据（ASCII）: "${asciiData}"`);
      logger.info(`收到串口响应数据（ASCII）: "${asciiData}"`);
    
      
      // 显示每个字符的ASCII码值
      const asciiCodes = [];
      for (let i = 0; i < asciiData.length; i++) {
        asciiCodes.push(asciiData.charCodeAt(i));
      }
      logger.info(`ASCII码值: [${asciiCodes.join(', ')}]`);
      
      responseData += asciiData;
      
      // 根据设备实际响应格式判断是否接收完成
      // 设备响应是"01 E1"，使用更精确的判断条件
      // 移除首尾空白字符后检查是否包含完整响应
      const trimmedResponse = responseData.trim();
      if (trimmedResponse === "01 E1" || trimmedResponse.endsWith(" 01 E1")) {
        responseReceived = true;
        clearTimeout(timer);
        serialPort.removeListener('data', dataHandler);
        resolve(responseData.trim());
      }
    };

    // 直接监听串口数据事件，不使用解析器
    serialPort.on('data', dataHandler);

    // 发送指令（与串口工具一致，不加回车换行）
    try {
      logger.info(`发送串口指令（ASCII）: "${command}"`);
      logger.info(`指令长度: ${command.length} 字符`);
      
      // 显示指令的ASCII码值
      const commandAsciiCodes = [];
      for (let i = 0; i < command.length; i++) {
        commandAsciiCodes.push(command.charCodeAt(i));
      }
      logger.info(`指令ASCII码值: [${commandAsciiCodes.join(', ')}]`);
      
      serialPort.write(command, (err) => { // 移除\r\n，与串口工具一致
        if (err) {
          clearTimeout(timer);
          serialPort.removeListener('data', dataHandler);
          reject(new Error(`发送指令失败: ${err.message}`));
        } else {
          logger.info('指令发送成功，等待设备响应...');
        }
      });
    } catch (error) {
      clearTimeout(timer);
      serialPort.removeListener('data', dataHandler);
      reject(new Error(`发送指令异常: ${error.message}`));
    }
  });
}

/**
 * 发送停止播放指令（固定指令 AA 03 01 02 BB EF）
 * @param {number} timeout - 超时时间（毫秒）
 * @returns {Promise<string>} 响应数据
 */
async function sendStopPlayCommand(timeout = 5000) {
  const stopCommand = "AA 03 01 02 BB EF";
  logger.info('开始执行停止播放指令...');
  try {
    const response = await sendSerialCommand(stopCommand, timeout);
    logger.info(`停止播放指令执行成功，设备响应: "${response}"`);
    return response;
  } catch (error) {
    logger.error(`停止播放指令执行失败: ${error.message}`);
    throw error;
  }
}

/**
 * 关闭串口连接
 * @returns {Promise<boolean>} 关闭是否成功
 */
async function closeSerialPort() {
  if (!serialPort || !serialPort.isOpen) {
    return true; // 已经关闭或不存在，直接返回成功
  }
  
  return new Promise((resolve, reject) => {
    serialPort.close((err) => {
      if (err) {
        logger.error(`关闭串口失败: ${err.message}`);
        isSerialPortConnected = false;
        resolve(false); // 即使出错也返回false，不中断流程
      } else {
        logger.info('串口已关闭');
        isSerialPortConnected = false;
        resolve(true);
      }
    });
  });
}

/**
 * 获取可用的串口列表
 * @returns {Promise<Array>} 串口列表
 */
async function getAvailablePorts() {
  return new Promise((resolve, reject) => {
    SerialPort.list()
      .then((ports) => {
        const availablePorts = ports.map(port => ({
          path: port.path,
          manufacturer: port.manufacturer,
          serialNumber: port.serialNumber,
          pnpId: port.pnpId
        }));
        resolve(availablePorts);
      })
      .catch((error) => {
        reject(new Error(`获取串口列表失败: ${error.message}`));
      });
  });
}

/**
 * 检查串口连接状态
 * @returns {boolean} 是否已连接
 */
function isConnected() {
  return isSerialPortConnected && serialPort && serialPort.isOpen;
}

// 导出模块
exports = module.exports = {
  initializeSerialPort,
  sendSerialCommand,
  sendStopPlayCommand,
  closeSerialPort,
  getAvailablePorts,
  isConnected
};