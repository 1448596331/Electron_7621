// 文件功能：封装串口通信逻辑
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const logger = require('./logger');

// 全局串口实例
let serialPort = null;
let parser = null;
let isSerialPortConnected = false;

/**
 * 初始化串口连接
 * @param {number} baudRate - 波特率，默认9600
 * @returns {Promise<boolean>} 连接是否成功
 */
async function initializeSerialPort(baudRate = 9600) {
  return new Promise(async (resolve, reject) => {
    try {
      // 从配置管理器获取手动配置的串口名称
      const configManager = require('./configManager');
      const portName = await configManager.getSerialPortName();
      
      console.log('初始化串口连接，端口:', portName, '波特率:', baudRate);
      
      // 如果串口已连接，先关闭
      if (serialPort && serialPort.isOpen) {
        closeSerialPort();
      }
      
      // 创建新的串口实例
      serialPort = new SerialPort({
        path: portName,
        baudRate: baudRate,
        dataBits: 8,
        stopBits: 1,
        parity: 'none'
      });
      
      // 创建解析器
      parser = serialPort.pipe(new ReadlineParser({ delimiter: '\r\n' }));
      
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
      
      // 监听数据接收
      parser.on('data', (data) => {
        logger.debug(`收到串口数据: ${data}`);
      });
      
    } catch (error) {
      console.error('初始化串口连接失败:', error);
      isSerialPortConnected = false;
      reject(error);
    }
  });
}

/**
 * 发送串口指令（不勾选hex，直接发送字符串）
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
        reject(new Error(`串口响应超时（${timeout}ms）`));
      }
    }, timeout);

    // 监听数据接收
    const dataHandler = (data) => {
      responseData += data.toString();
      responseReceived = true;
      
      clearTimeout(timer);
      parser.removeListener('data', dataHandler);
      resolve(responseData.trim());
    };

    parser.on('data', dataHandler);

    // 发送指令（直接发送字符串，不进行hex转换）
    try {
      logger.info(`发送串口指令: ${command}`);
      serialPort.write(command + '\r\n', (err) => {
        if (err) {
          clearTimeout(timer);
          parser.removeListener('data', dataHandler);
          reject(new Error(`发送指令失败: ${err.message}`));
        }
      });
    } catch (error) {
      clearTimeout(timer);
      parser.removeListener('data', dataHandler);
      reject(new Error(`发送指令异常: ${error.message}`));
    }
  });
}

/**
 * 发送停止播放指令（固定指令 AA 03 01 02 BB EF）
 * @param {number} timeout - 超时时间（毫秒）
 * @returns {Promise<string>} 响应数据
 */
async function sendStopPlayCommand(timeout = 3000) {
  const stopCommand = "AA 03 01 02 BB EF";
  return await sendSerialCommand(stopCommand, timeout);
}

/**
 * 关闭串口连接
 */
function closeSerialPort() {
  if (serialPort && serialPort.isOpen) {
    serialPort.close((err) => {
      if (err) {
        logger.error(`关闭串口失败: ${err.message}`);
      } else {
        logger.info('串口已关闭');
        isSerialPortConnected = false;
      }
    });
  }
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
 * 检查串口是否已连接
 * @returns {boolean} 串口连接状态
 */
function getSerialPortConnectionStatus() {
  return isSerialPortConnected;
}

module.exports = {
  initializeSerialPort,
  sendSerialCommand,
  sendStopPlayCommand,
  closeSerialPort,
  getAvailablePorts,
  isSerialPortConnected: getSerialPortConnectionStatus
};