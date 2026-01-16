// 功能：管理多设备并发多功能测试流程
const { ipcMain, dialog } = require('electron');
const db = require('../db/db');
const communicator = require('./communicator');
const logger = require('./logger');
const os = require('os');
const path = require('path'); // 导入path模块
const HttpServer = require('./httpServer');
const configManager = require('./configManager');
const audioPlayer = require('./audioPlayer'); // 引入音频播放管理器
const serialCommunicator = require('./serialCommunicator'); // 添加串口通信模块导入

// 全局变量
let httpServer = null;

// 常见错误码映射表
// 在errorCodeMap定义后添加这两个函数
const errorCodeMap = {
  '01 F1': '起始码或结束码不正确',
  '01 F3': '校验码不正确',
  '01 F22': '设备正在播放中，触发失败',
  '01 F23': '音频文件查询不存在',
  '01 F27': '上传文件格式不符合要求，只支持MP3文件',
  '01 F28': '设备下载文件失败',
  '01 F35': '恢复出厂设置失败',
  '01 F2': '长度不正确',
  '01 F4': '不支持的操作',
  '01 F71': 'TCP连接超时',
  '01 F65': '音频文件上传V2上传失败',
  '01 F61': '设备麦克风录音采集失败'
};

// 使用Map缓存错误码查找以提高性能
const errorCodeCache = new Map();

// 添加输入验证函数
function validateDevice(device) {
  if (!device || !device.ip || !device.port) {
    throw new Error('设备信息不完整');
  }
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(device.ip)) {
    throw new Error('设备IP地址格式不正确');
  }
  if (device.port < 1 || device.port > 65535) {
    throw new Error('设备端口号无效');
  }
}

// 改进日志格式辅助函数
function logTestStep(deviceIp, step, message) {
  logger.info(`[${deviceIp}] 步骤${step}: ${message}`);
}

// 统一的formatErrorMessage函数定义
function formatErrorMessage(stepName, errorInfo) {
  if (!stepName || !errorInfo) {
    return '未知错误';
  }
  return `${stepName}，${errorInfo}`.replace(/\s+/g, ' ').trim();
}

// 统一的identifyErrorCode函数定义（合并两种逻辑）
function identifyErrorCode(errorMessage) {
  if (!errorMessage) return '无响应';
  
  // 检查缓存
  if (errorCodeCache.has(errorMessage)) {
    return errorCodeCache.get(errorMessage);
  }
  
  let result = '';
  
  // 如果传入的是响应字符串，先检查是否包含错误码
  for (const [code, description] of Object.entries(errorCodeMap)) {  
    if (errorMessage.includes(code)) {
      // 返回格式：包含错误码和描述
      result = `${code}: ${description}`;
      errorCodeCache.set(errorMessage, result);
      return result;
    }
  }
  
  // 如果响应中包含01 F开头的内容，可能是未知错误码
  const errorCodeMatch = errorMessage.match(/01 F[0-9A-F]+/);
  if (errorCodeMatch) {
    result = `${errorCodeMatch[0]}: 未知错误`;
    errorCodeCache.set(errorMessage, result);
    return result;
  }
  
  // 特殊处理超时错误
  if (errorMessage.includes('超时')) {
    result = errorMessage;
    errorCodeCache.set(errorMessage, result);
    return result;
  }
  
  // 如果响应不匹配预期格式，返回原始响应
  result = errorMessage || '未知错误';
  errorCodeCache.set(errorMessage, result);
  return result;
}

// 功能测试配置
const functionTests = {
  stopPlay: {
    id: 'stopPlay',
    name: '停止播放',
    description: '发送停止播放指令',
    hexCommand: "AA 03 01 02 BB EF",
    expectedResponse: "01 E1",  // 预期的响应
    timeout: 5000,   // 超时时间
    intervalAfter: 3000   // 测试完成后等待时间
    
  },
  playAudio: {
    id: 'playAudio',
    name: '播放音频并调节音量',
    description: '发送播放音频指令，并在播放过程中自动调节音量：2→0→5',
    hexCommand: "AA 06 01 10 7.mp3 0 0 BB EF",
    expectedResponse: "01 E1",
    timeout: 10000,
    intervalAfter: 0,
    playWithVolumeAdjust: true,  // 标记为播放音频并调节音量功能
    volumeSequence: [2, 0, 5],
    playWaitTime: 200,
    stepInterval: 2500 
  },
  MicRecord: {
    id: 'MicRecord',
    name: '录音采集',
    description: '发送录音采集指令，录音完成后自动上传',
    hexCommand: null,
    expectedResponse: "01 E1",
    timeout: 10000,   // 等待响应的最大超时时间
    intervalAfter: 5000,
    dynamicCommand: true,
    recordDuration: 5,
    uploadEnabled: true
  },
  adjustVolume: {
    id: 'adjustVolume',
    name: '音量调节',
    description: '发送音量调节指令',
    hexCommand: "AA 03 01 05 BB EF",
    expectedResponse: "01 E1",
    timeout: 5000,
    intervalAfter: 1000
  },
  audioInOn: {
    id: 'audioInOn',
    name: 'audio in 完整流程',
    description: '开启audioin、播放录音文件、关闭audioin',
    hexCommand: "AA 05 01 22 lineen 1 BB EF",
    expectedResponse: "01 E1",
    timeout: 10000,
    intervalAfter: 2000,
    customFunction: true  // 添加自定义函数标志
  },
  Relay: {
    id: 'Relay',
    name: '继电器控制',
    description: '发送继电器控制指令',
    hexCommand: "AA 05 01 16 1 0 BB EF",
    expectedResponse: "01 E1",
    timeout: 10000,
    intervalAfter: 2000,
    relaySequence: [1, 0],
    stepInterval: 2000 
  },
  Restore: {
    id: 'Restore',
    name: '恢复出厂设置',
    description: '发送恢复出厂设置指令',
    hexCommand: "AA 03 01 09 BB EF",
    expectedResponse: "01 E1",
    timeout: 10000,
    intervalAfter: 2000
  }   
};

// 默认测试顺序
const defaultTestOrder = ['playAudio', 'MicRecord', 'stopPlay', 'audioInOn', 'Relay'];

// 全局测试状态管理
let isTesting = false;
let currentTestPromises = new Set();
let stopRequested = false;
let currentTestingDevices = new Map(); // 添加这一行，deviceId => { ip, port, mainWindow }

/**
 * 将十六进制字符串转换为Buffer
 */
function hexStringToBuffer(hexString) {
  const cleanHex = hexString.replace(/\s+/g, '');
  return Buffer.from(cleanHex, 'hex');
}

/**
 * 初始化HTTP服务器
 */
async function initializeHttpServer() {
  try {
    // 首先检查main.js中是否已经启动了HTTP服务器
    const mainHttpServer = require('../main').getHttpServer();
    if (mainHttpServer) {
      logger.info('检测到主进程已启动HTTP服务器，直接使用');
      httpServer = mainHttpServer;
      return httpServer;
    }
    
    // 如果主进程没有启动，再自己启动
    if (!httpServer) {
      httpServer = new HttpServer();
      await httpServer.initialize(8099);
      logger.info('HTTP服务器初始化完成，准备接收录音文件上传');
    }
    return httpServer;
  } catch (error) {
    logger.error('HTTP服务器初始化失败:', error);
    throw error;
  }
}

/**
 * 生成录音文件上传URL
 */
async function generateRecordUploadURL(deviceIP) {
  try {
    // 直接调用configManager.getLocalIP()，不使用缓存
    const localIP = await configManager.getLocalIP();
    return `http://${localIP}:8099/v2/iot/api/micRecordUpload`;
  } catch (error) {
    console.error('获取配置的本机IP失败:', error);
    return `http://127.0.0.1:8099/v2/iot/api/micRecordUpload`;
  }
}

/**
 * 生成录音采集指令
 */
async function generateRecordHexCommand(deviceIP) {
  const uploadURL = await generateRecordUploadURL(deviceIP);
  return `AA 05 01 13 5 ${uploadURL} BB EF`;
}

/**
 * 生成音量调节指令
 */
function generateVolumeCommand(volumeLevel) {
  const volumeHex = volumeLevel.toString(16).padStart(2, '0').toUpperCase();
  return `AA 04 01 03 ${volumeHex} BB EF`;
}

/**
 * 生成调节继电器指令
 */
function generateRelayCommand(relayLevel) {
  const relayHex = relayLevel.toString(16).padStart(2, '0').toUpperCase(); // 转为两位十六进制
  return `AA 05 01 16 1 ${relayHex} BB EF`;
}

/**
 * 检查是否已请求停止测试
 */
function shouldStopTest() {
  return stopRequested;
}

/**
 * 带有停止检查的延迟函数
 */
async function delayWithStopCheck(ms) {
  const startTime = Date.now();
  const checkInterval = 100;
  
  while (Date.now() - startTime < ms) {
    if (shouldStopTest()) {
      throw new Error('测试已取消');
    }
    await new Promise(resolve => setTimeout(resolve, checkInterval));
  }
}

/**
 * 执行音频播放并在播放过程中调节音量
 */
async function executePlayAudioWithVolumeAdjust(device, functionConfig) {
  logger.info(`开始音频播放并在播放过程中调节音量 - 设备: ${device.ip}`);
  
  const stepResults = [];
  
  // 1. 发送播放音频指令
  logger.info(`发送播放音频指令: ${functionConfig.hexCommand}`);
  
  const playResponse = await communicator.sendHexCommand(
    device.ip, 
    device.port, 
    functionConfig.hexCommand,
    5000
  );
  
  if (playResponse && playResponse.length > 0) {
    logger.info(`设备 ${device.ip} 播放音频响应: ${playResponse}`);
  }
  
  // 验证响应是否为期望的响应
  const expectedResponse = "01 E1";
  const responseMatch = playResponse === expectedResponse;
  
  stepResults.push({
    step: 0,
    action: '播放音频',
    command: functionConfig.hexCommand,
    response: playResponse || '无响应',
    expected: expectedResponse,
    success: responseMatch,
    stepName: '播放音频'
  });
  
  // 如果响应与预期不符，停止测试并标记为失败
  if (!responseMatch) {
    const errorInfo = identifyErrorCode(playResponse);
    const formattedError = formatErrorMessage('播放音频失败', errorInfo);
    throw new Error(formattedError);
  }
  
  // 2. 等待后开始音量调节
  logger.info(`等待${functionConfig.playWaitTime}ms后开始音量调节...`);
  await delayWithStopCheck(functionConfig.playWaitTime);
  
  // 3. 执行音量调节序列
  for (let i = 0; i < functionConfig.volumeSequence.length; i++) {
    if (shouldStopTest()) {
      throw new Error('测试已取消');
    }
    
    const volumeLevel = functionConfig.volumeSequence[i];
    const stepNumber = i + 1;
    
    logger.info(`执行第${stepNumber}步音量调节: 音量${volumeLevel}`);
    
    const hexCommand = generateVolumeCommand(volumeLevel);
    
    try {
      const response = await communicator.sendHexCommand(
        device.ip, 
        device.port, 
        hexCommand,
        5000
      );
      
      logger.info(`设备 ${device.ip} 第${stepNumber}步音量调节完成: ${hexCommand}`);
      
      if (response && response.length > 0) {
        logger.info(`设备 ${device.ip} 收到响应: ${response}`);
      }
      
      // 验证音量调节响应是否为期望的响应
      const volumeExpectedResponse = "01 E1";
      const volumeResponseMatch = response === volumeExpectedResponse;
      
      stepResults.push({
        step: stepNumber,
        action: `调节音量至${volumeLevel}`,
        command: hexCommand,
        response: response || '无响应',
        expected: volumeExpectedResponse,
        success: volumeResponseMatch,
        stepName: `音量调节${volumeLevel}`
      });
      
      // 如果音量调节响应与预期不符，停止测试并标记为失败
      if (!volumeResponseMatch) {
        const errorInfo = identifyErrorCode(response);
        const formattedError = formatErrorMessage(`音量调节失败，当前音量已调节至${volumeLevel}`, errorInfo);
        throw new Error(formattedError);
      }
      
      // 如果不是最后一步，等待间隔
      if (i < functionConfig.volumeSequence.length - 1) {
        logger.info(`等待${functionConfig.stepInterval}ms后执行下一步...`);
        await delayWithStopCheck(functionConfig.stepInterval);
      }
      
    } catch (error) {
      logger.error(`第${stepNumber}步音量调节失败: ${error.message}`);
      
      const errorInfo = identifyErrorCode(error.message);
      const formattedError = formatErrorMessage(`第${stepNumber}步音量调节`, errorInfo);
      
      // 添加失败步骤结果
      stepResults.push({
        step: stepNumber,
        action: `调节音量至${volumeLevel}`,
        command: hexCommand,
        response: error.message,
        expected: volumeExpectedResponse,
        success: false,
        stepName: `音量调节${volumeLevel}`
      });
      
      // 停止测试并标记为失败
      throw new Error(formattedError);
    }
  }
  
  // 所有步骤完成，返回成功结果
  return {
    success: true,
    stepResults: stepResults
  };
}

/**
 * 执行audio in完整流程测试
 */
async function audioInPlayRecord(device, functionConfig) {
  logger.info(`开始执行audio in完整流程测试 - 设备: ${device.ip}`);
  
  const stepResults = [];
  
  try {
    // 步骤1: 发送audio in打开指令
    logger.info('步骤1: 发送audio in打开指令');
    
    const audioInCommand = "AA 05 01 22 lineen 1 BB EF";
    const audioInResponse = await communicator.sendHexCommand(
      device.ip,
      device.port,
      audioInCommand,
      functionConfig.timeout
    );
    
    logger.info(`设备 ${device.ip} audio in打开指令响应: ${audioInResponse}`);
    
    // 验证响应是否为期望的"01 E1"
    const expectedResponse = "01 E1";
    const responseMatch = audioInResponse === expectedResponse;
    
    stepResults.push({
      step: 1,
      action: '发送audio in打开指令',
      command: audioInCommand,
      response: audioInResponse || '无响应',
      success: responseMatch,
      expected: expectedResponse,
      stepName: '开启audio in'
    });
    
    if (!responseMatch) {
      const errorInfo = identifyErrorCode(audioInResponse);
      const formattedError = formatErrorMessage('开启audio in', errorInfo);
      throw new Error(formattedError);
    }
    
    logger.info('audio in打开指令验证成功，等待2秒后播放录音文件...');
    await delayWithStopCheck(2000);
    
    // 步骤2: 播放最新录音文件
    logger.info('步骤2: 播放最新录音文件');
    
    const latestRecordFile = audioPlayer.getLatestRecordFile();
    if (!latestRecordFile) {
      throw new Error('未找到可播放的录音文件');
    }
    
    await audioPlayer.playFile(latestRecordFile, 5000); // 播放5秒
    
    stepResults.push({
      step: 2,
      action: '播放录音文件',
      command: '播放音频文件',
      response: `成功播放: ${path.basename(latestRecordFile)}`,
      success: true,
      stepName: '播放录音文件'
    });
    
    logger.info('录音文件播放完成，等待2秒后发送audio in关闭指令...');
    await delayWithStopCheck(2000);
    
    // 步骤3: 发送audio in关闭指令
    logger.info('步骤3: 发送audio in关闭指令');
    
    const audioInOffCommand = "AA 05 01 22 lineen 0 BB EF";
    
    const audioInOffResponse = await communicator.sendHexCommand(
      device.ip,
      device.port,
      audioInOffCommand,
      functionConfig.timeout
    );
    
    logger.info(`设备 ${device.ip} audio in关闭指令响应: ${audioInOffResponse}`);
    
    // 验证响应是否为期望的"01 E1"
    const offResponseMatch = audioInOffResponse === expectedResponse;
    
    stepResults.push({
      step: 3,
      action: '发送audio in关闭指令',
      command: audioInOffCommand,
      response: audioInOffResponse || '无响应',
      success: offResponseMatch,
      expected: expectedResponse,
      stepName: '关闭audio in'
    });
    
    if (!offResponseMatch) {
      logger.warn(`audio in关闭指令响应不匹配，期望: ${expectedResponse}，实际: ${audioInOffResponse}`);
    }
    
    logger.info('等待1秒后清空录音文件...');
    await delayWithStopCheck(1000);
    
    // 步骤4: 清空录音文件
    logger.info('步骤4: 清空录音文件');
    
    const clearResult = await audioPlayer.clearRecordFiles();
    
    stepResults.push({
      step: 4,
      action: '清空录音文件',
      command: '删除录音目录中的音频文件',
      response: `删除 ${clearResult.deleted || 0} 个文件`,
      success: clearResult.success,
      stepName: '清空录音文件'
    });
    
    if (!clearResult.success) {
      logger.warn('清空录音文件时出现警告，但测试继续执行');
    }
    
    logger.info('audio in完整流程测试完成');
    
    return {
      success: true,
      command: 'audio in完整流程',
      response: '测试完成',
      stepResults: stepResults,
      functionName: functionConfig.name
    };
  } catch (error) {
    logger.error('audio in完整流程测试失败:', error);
    
    // 记录失败步骤
    if (stepResults.length === 0) {
      stepResults.push({
        step: 1,
        action: '发送audio in打开指令',
        command: 'AA 05 01 22 lineen 1 BB EF',
        response: error.message,
        success: false,
        stepName: '开启audio in'
      });
    }
    
    return {
      success: false,
      command: 'audio in完整流程测试',
      response: error.message,
      stepResults: stepResults,
      functionName: functionConfig.name
    };
  }
}

/**
 * 执行继电器控制测试
 */
async function executeRelayControl(device, functionConfig) {
  logger.info(`开始继电器控制 - 设备: ${device.ip}`);
  const stepResults = [];
  
  // 添加循环逻辑来遍历relaySequence
  for (let i = 0; i < functionConfig.relaySequence.length; i++) {
    const relayState = functionConfig.relaySequence[i];
    const stepNumber = i + 1;
    logger.info(`执行第${stepNumber}步继电器控制: 状态${relayState}`);
    
    const hexCommand = generateRelayCommand(relayState);
    try {
      const relayResponse = await communicator.sendHexCommand(
        device.ip, 
        device.port, 
        hexCommand,
        5000
      );
      
      logger.info(`设备 ${device.ip} 第${stepNumber}步继电器控制响应: ${relayResponse}`);
        
      stepResults.push({
        step: stepNumber,
        action: `控制继电器至${relayState}`,
        command: hexCommand,
        response: relayResponse || '无响应',
        success: true,
        stepName: `继电器控制${relayState}`
      });
      
      // 如果不是最后一步，等待间隔
      if (i < functionConfig.relaySequence.length - 1) {
        logger.info(`等待${functionConfig.stepInterval}ms后执行下一步...`);
        await delayWithStopCheck(functionConfig.stepInterval);
      }
      
    } catch (error) {
      logger.error(`第${stepNumber}步继电器控制失败: ${error.message}`);
      
      const errorInfo = identifyErrorCode(error.message);
      const formattedError = formatErrorMessage(`继电器控制${relayState}`, errorInfo);
      
      stepResults.push({
        step: stepNumber,
        action: `控制继电器至${relayState}`,
        command: hexCommand,
        response: formattedError,
        success: false,
        stepName: `继电器控制${relayState}`
      });
      
      throw new Error(formattedError);
    }
  }

  logger.info(`继电器控制完成: ${functionConfig.relaySequence.join('->')}`);

  return {
    success: true,
    command: '继电器控制序列',
    response: `完成继电器控制: ${functionConfig.relaySequence.join('->')}`,
    stepResults: stepResults,
    functionName: functionConfig.name
  };
}

/**
 * 执行单个功能测试
 */
async function executeFunctionTest(device, functionConfig) {
  // 添加参数验证
  if (!device || !functionConfig) {
    throw new Error('设备或功能配置不能为空');
  }
  
  // 验证设备连接信息
  validateDevice(device);
  
  logTestStep(device.ip, functionConfig.id, `开始执行: ${functionConfig.name}`);
  
  let hexCommand = functionConfig.hexCommand;
  
  // 如果是录音采集功能，确保HTTP服务器已启动
  if (functionConfig.id === 'MicRecord' && functionConfig.uploadEnabled) {
    try {
      await initializeHttpServer();
      logger.info('HTTP服务器已启动，准备接收录音文件上传');
    } catch (error) {
      logger.error('录音采集功能需要HTTP服务器，但启动失败:', error);
      const formattedError = formatErrorMessage('初始化HTTP服务器', 'HTTP服务器启动失败');
      throw new Error(formattedError);
    }
  }
  
  // 如果是音频播放过程中调节音量功能
  if (functionConfig.playWithVolumeAdjust) {
    return await executePlayAudioWithVolumeAdjust(device, functionConfig);
  }
  
  // 如果是自定义功能（如audio in播放录音）
  if (functionConfig.customFunction) {
    return await audioInPlayRecord(device, functionConfig);
  }
  
  // 如果是动态生成指令的功能（如录音采集）
  if (functionConfig.dynamicCommand) {
    hexCommand = await generateRecordHexCommand(device.ip);
    logger.info(`生成录音采集指令: ${hexCommand}`);
  }

  // 修复：检查relaySequence属性而不是Relay属性
  if (functionConfig.relaySequence) {
    return await executeRelayControl(device, functionConfig);
  }
  
  // 如果是停止播放功能，通过串口发送指令
  if (functionConfig.id === 'stopPlay') {
    return await executeStopPlayViaSerial(device, functionConfig);
  }
  
  // 检查指令是否为空
  if (!hexCommand) {
    const formattedError = formatErrorMessage(functionConfig.name, '指令为空，无法执行');
    throw new Error(formattedError);
  }

  const response = await communicator.sendHexCommand(
    device.ip, 
    device.port, 
    hexCommand,
    functionConfig.timeout
  );
  
  logger.info(`设备 ${device.ip} 发送指令: ${hexCommand}`);
  
  if (response && response.length > 0) {
    logger.info(`设备 ${device.ip} 收到响应: ${response}`);
  }
  
  // 检查预期响应
  if (functionConfig.expectedResponse) {
    if (response !== functionConfig.expectedResponse) {
      // 识别错误码
      const errorInfo = identifyErrorCode(response || '无响应');
      const formattedError = formatErrorMessage(functionConfig.name, errorInfo);
      
      throw new Error(formattedError);
    }
  }
  
  // 处理上传信息
  let uploadInfo = null;
  if (functionConfig.id === 'MicRecord' && functionConfig.uploadEnabled) {
    uploadInfo = {
      uploadUrl: await generateRecordUploadURL(device.ip),
      uploadEnabled: true,
      message: '录音采集指令已发送，设备将在录音完成后自动上传文件'
    };
  }
  
  return {
    success: true,
    command: hexCommand,
    response: response || '无响应',
    uploadInfo: uploadInfo,
    functionName: functionConfig.name
  };
}

/**
 * 执行单个设备的完整测试流程
 */
async function runDeviceTest(device, testOrder = defaultTestOrder, mainWindow) {
  console.log(`runDeviceTest - 开始测试设备:`, {
    deviceId: device.id,
    deviceIp: device.ip,
    devicePort: device.port,
    rs485Port: device.rs485_port, // 添加rs485端口信息
    mainWindowValid: !!(mainWindow && !mainWindow.isDestroyed())
  });
  
  // 添加设备到当前测试设备列表
  currentTestingDevices.set(device.id, {
    ip: device.ip,
    port: device.port,
    rs485_port: device.rs485_port, // 添加rs485端口信息
    mainWindow: mainWindow
  });
  
  const testResults = {
    deviceId: device.id,
    deviceIp: device.ip,
    progress: 0,
    status: 'running',
    functionResults: [],
    startTime: new Date(),
    endTime: null
  };

  const totalSteps = testOrder.length + 1; // +1 for TCP connection check
  const stepProgress = 100 / totalSteps;
  let currentStep = 0;

  try {
    // 1. TCP连接验证
    logger.info(`开始测试设备：${device.id}（${device.ip}:${device.port}）`);
    
    if (shouldStopTest()) {
      throw new Error('测试已取消');
    }
    
    const isConnected = await communicator.checkTcp(device.ip, device.port);
    if (!isConnected) {
      const errorMessage = formatErrorMessage('TCP连接验证', 'TCP连接失败');
      throw new Error(errorMessage);
    }

    // TCP连接验证后更新进度
    currentStep++;
    testResults.progress = Math.round(currentStep * stepProgress);
    
    // 发送进度到前端
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('test:deviceProgress', {
        ...testResults,
        message: 'TCP连接验证通过',
        currentFunction: 'TCP连接验证'
      });
    }
    
    // 2. 依次执行功能测试
    for (let i = 0; i < testOrder.length; i++) {
      if (shouldStopTest()) {
        throw new Error('测试已取消');
      }
      
      const functionName = testOrder[i];
      const functionConfig = functionTests[functionName];
      
      if (!functionConfig) {
        logger.warn(`未知功能: ${functionName}，跳过`);
        continue;
      }
    
      // 功能间隔等待
      if (i > 0) {
        const previousFunctionName = testOrder[i - 1];
        const previousFunctionConfig = functionTests[previousFunctionName];
        const intervalMs = previousFunctionConfig.intervalAfter || 0;
        
        if (intervalMs > 0) {
          logger.info(`等待${intervalMs}ms间隔后执行 ${functionConfig.name}...`);
          
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('test:deviceProgress', {
              ...testResults,
              message: `等待${intervalMs}ms间隔...`,
              currentFunction: '间隔等待'
            });
          }
          
          await delayWithStopCheck(intervalMs);
          
          if (shouldStopTest()) {
            throw new Error('测试已取消');
          }
        }
      }
    
      try {
        // 执行功能测试
        const functionResult = await executeFunctionTest(device, functionConfig);
        
        // 确保functionResult包含functionName
        if (!functionResult.functionName) {
          functionResult.functionName = functionConfig.name;
        }
        
        testResults.functionResults.push(functionResult);
        
        // 更新进度
        currentStep++;
        testResults.progress = Math.round(currentStep * stepProgress);
        
        // 发送进度到前端
        if (mainWindow && !mainWindow.isDestroyed()) {
          const message = functionResult.success ? 
            `${functionConfig.name}通过` : 
            `${functionConfig.name}失败`;
          
          mainWindow.webContents.send('test:deviceProgress', {
            ...testResults,
            message: message,
            currentFunction: functionConfig.name
          });
        }
      } catch (error) {
        // 处理功能测试失败，记录详细的错误信息
        logger.error(`功能测试 ${functionConfig.name} 失败:`, error.message);
        
        // 测试失败时更新测试结果和进度到数据库
        try {
          console.log('测试失败，更新数据库，设备ID:', device.id, '进度:', testResults.progress);
          
          await db.device.updateTestResult(
            device.id,
            'fail',
            error.message,
            [],
            '',
            testResults.progress
          );
          
          console.log(`设备${device.id} - 失败测试结果已保存到数据库`);
        } catch (dbError) {
          console.error(`设备${device.id} - 保存失败测试结果到数据库失败:`, dbError);
        }
        
        // 创建失败结果对象
        const failedResult = {
          success: false,
          command: functionConfig.hexCommand || '动态生成指令',
          response: error.message,
          errorMessage: formatErrorMessage(functionConfig.name, error.message),
          functionName: functionConfig.name,
          stepName: functionConfig.name
        };
        
        testResults.functionResults.push(failedResult);
        
        // 更新进度
        currentStep++;
        testResults.progress = Math.round(currentStep * stepProgress);
        
        // 发送失败进度到前端
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('test:deviceProgress', {
            ...testResults,
            message: formatErrorMessage(functionConfig.name, error.message),
            currentFunction: functionConfig.name
          });
        }
        
        // 测试失败后立即停止执行后续测试
        throw error;
      }
    }
    
    // 3. 所有测试完成，设置最终状态
    testResults.status = 'completed';
    testResults.progress = 100; // 确保进度为100%
    testResults.endTime = new Date();
    
    // 收集故障信息 - 使用格式化函数生成标准格式
    const failedFunctions = testResults.functionResults.filter(result => !result.success);
    
    // 生成标准格式的错误信息：{测试步骤名称}，{设备返回的失败原因}
    const failureReasons = failedFunctions.map(f => {
      // 如果错误信息已经是标准格式，直接使用
      if (f.response && f.response.includes('，') && !f.response.includes('响应不匹配')) {  
        return f.response;
      }
      // 否则，使用functionName和错误信息生成标准格式
      const stepName = f.functionName || f.stepName || '未知步骤';
      const errorInfo = f.errorMessage || f.response || '未知错误';
      return formatErrorMessage(stepName, errorInfo);
    }).join('; ');
    
    const faultyComponents = [...new Set(failedFunctions.flatMap(f => f.faultyComponents || []))];
    
    // 测试完成时更新测试结果和进度到数据库
    try {
      const testResultStatus = failedFunctions.length > 0 ? 'fail' : 'pass';  
      console.log('准备更新数据库，设备ID:', device.id, '结果:', testResultStatus, '进度:', testResults.progress);
      
      // 确保调用updateTestResult方法
      const dbResult = await db.device.updateTestResult(
        device.id,
        testResultStatus,
        failureReasons,
        faultyComponents,
        '',
        testResults.progress
      );
      
      console.log(`数据库更新结果:`, dbResult);
      
      // 发送测试完成事件到前端
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('test:deviceComplete', {
          ...testResults,
          failureReasons: failureReasons,
          faultyComponents: faultyComponents,
          testResult: testResultStatus
        });
      }
    } catch (dbError) {
      console.error(`设备${device.id} - 保存测试结果到数据库失败:`, dbError);
    }
    
    return testResults;
    
  } catch (error) {
    // 错误处理
    testResults.status = 'failed';
    testResults.endTime = new Date();
    testResults.error = error.message;

    // 测试失败时，尝试发送停止播放指令给设备，确保设备回到初始状态
    try {
      const stopPlayConfig = functionTests['stopPlay'];
      if (stopPlayConfig && stopPlayConfig.hexCommand) {
        logger.info(`测试失败，尝试停止设备${device.ip}的播放状态`);
        await communicator.sendHexCommand(
          device.ip, 
          device.port, 
          stopPlayConfig.hexCommand,
          stopPlayConfig.timeout
        );
        logger.info(`已发送停止播放指令给设备${device.ip}`);
      }
    } catch (stopError) {
      logger.warn(`发送停止播放指令失败: ${stopError.message}`);
      // 停止播放指令发送失败不影响测试失败的处理
    }
    
    // 测试失败时更新测试结果和进度到数据库
    try {
      console.log('测试失败，更新数据库，设备ID:', device.id, '进度:', testResults.progress);
      
      // 修复后的代码
      await db.device.updateTestResult(
        device.id,
        'fail',
        error.message,
        [],
        '',
        testResults.progress
      );
      
      console.log(`设备${device.id} - 失败测试结果已保存到数据库`);
    } catch (dbError) {
      console.error(`设备${device.id} - 保存失败测试结果到数据库失败:`, dbError);
    }
    
    // 发送错误信息到前端
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('test:deviceComplete', testResults);
    }
    
    return testResults;
  } finally {
    // 确保无论测试结果如何，设备都会从当前测试设备列表中移除
    if (currentTestingDevices.has(device.id)) {
      currentTestingDevices.delete(device.id);
      logger.info(`设备${device.id}已从当前测试设备列表中移除`);
    }
  }
  
  return testResults;
}

/**
 * 停止单个设备测试（通过TCP发送停止播放指令）
 */
async function stopDeviceTest(deviceId) {
  try {
    const device = currentTestingDevices.get(deviceId);
    if (!device) {
      logger.warn(`设备 ${deviceId} 不在当前测试列表中`);
      return false;
    }
    
    logger.info(`停止设备测试并发送停止播放指令 - 设备: ${device.ip}:${device.port}`);
    
    // 通过TCP发送停止播放指令
    const response = await communicator.sendHexCommand(
      device.ip, 
      device.port, 
      "AA 03 01 02 BB EF",
      3000
    );
    
    logger.info(`设备 ${device.ip} 通过TCP发送停止播放指令: AA 03 01 02 BB EF`);
    
    if (response && response.length > 0) {
      logger.info(`设备 ${device.ip} TCP响应: ${response}`);
    }
    
    // 从当前测试设备列表中移除
    currentTestingDevices.delete(deviceId);
    
    return true;
    
  } catch (error) {
    logger.error(`停止设备测试失败: ${error.message}`);
    return false;
  }
}

/**
 * 批量停止设备测试（通过TCP发送停止播放指令）
 */
async function stopMultipleDeviceTests(deviceIds) {
  const results = [];
  
  for (const deviceId of deviceIds) {
    try {
      const success = await stopDeviceTest(deviceId);
      results.push({
        deviceId: deviceId,
        success: success
      });
    } catch (error) {
      logger.error(`停止设备 ${deviceId} 测试失败: ${error.message}`);
      results.push({
        deviceId: deviceId,
        success: false,
        error: error.message
      });
    }
  }
  
  return results;
}

/**
 * 开始多设备并发测试
 * 通过串口执行停止播放功能
 */
async function executeStopPlayViaSerial(device, functionConfig) {
  try {
    // 从数据库表dict.rs485_port获取RS485端口配置
    const configManager = require('./configManager');
    const rs485Port = await configManager.getConfig('rs485_port');
    
    logger.info(`通过串口执行停止播放功能 - 设备: ${device.ip}, RS485端口: ${rs485Port}`);
    
    // 检查是否配置了RS485端口
    if (!rs485Port) {
      const formattedError = formatErrorMessage(functionConfig.name, 'RS485端口未配置，请先配置RS485串口');
      throw new Error(formattedError);
    }
    
    // 初始化串口连接（使用从数据库获取的端口）
    await serialCommunicator.initializeSerialPort(9600);
    
    // 发送停止播放指令（ASCII格式）
    const response = await serialCommunicator.sendStopPlayCommand(functionConfig.timeout);
    
    logger.info(`设备 ${device.ip} 通过串口发送停止播放指令: AA 03 01 02 BB EF`);
    
    if (response && response.length > 0) {
      logger.info(`设备 ${device.ip} 串口响应: ${response}`);
    }
    
    // 响应校验：无论是否配置expectedResponse，都默认检查"01 E1"
    const expectedResponse = functionConfig.expectedResponse || "01 E1";
    logger.info(`期望响应: "${expectedResponse}", 实际响应: "${response || '无响应'}"`);
    
    if (response !== expectedResponse) {
      // 识别错误码
      const errorInfo = identifyErrorCode(response || '无响应');
      const formattedError = formatErrorMessage(functionConfig.name, errorInfo);
      
      throw new Error(formattedError);
    }
    
    return {
      success: true,
      command: 'AA 03 01 02 BB EF (串口ASCII)',
      response: response || '无响应',
      functionName: functionConfig.name,
      viaSerial: true
    };
  } catch (error) {
    logger.error(`执行停止播放功能失败 - 设备: ${device.ip}, 错误: ${error.message}`);
    
    // 直接抛出错误，确保测试终止
    throw error;
  }
}
 
async function startBatchTest(deviceIds, testOrder = defaultTestOrder, mainWindow, maxConcurrent = 5) {
  stopRequested = false;
  isTesting = true;
  currentTestPromises.clear();

  const allDevices = await db.device.getAll();
  const devices = allDevices.filter(d => deviceIds.includes(d.id));

  if (devices.length === 0) {
    isTesting = false;
    if (mainWindow) {
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: '测试提示',
        message: '未选择任何设备',
        buttons: ['确定']
      });
    }
    return { success: false, message: '未选择任何设备' };
  }

  logger.info(`开始并发测试，设备数量: ${devices.length}，并发数: ${maxConcurrent}，测试顺序: ${testOrder.join(', ')}`);

  const batchResults = {
    total: devices.length,
    success: 0,
    failed: 0,
    cancelled: 0,
    deviceResults: [],
    startTime: new Date(),
    endTime: null,
    progress: 0
  };

  try {
    const executingPromises = new Set();
    const allResults = [];
    const startedPromises = [];

    // 创建设备测试Promise数组
    const devicePromises = devices.map(device => async () => {
      if (shouldStopTest()) return;
      
      const testPromise = runDeviceTest(device, testOrder, mainWindow);
      
      executingPromises.add(testPromise);
      currentTestPromises.add(testPromise);
      try {
        const result = await testPromise;
        allResults.push(result);
        
        if (result.status === 'completed') {
          const failedFunctions = result.functionResults.filter(r => !r.success);
          if (failedFunctions.length > 0) {
            batchResults.failed++;
          } else {
            batchResults.success++;
          }
        } else if (result.status === 'cancelled') {
          batchResults.cancelled++;
        } else {
          batchResults.failed++;
        }
      } catch (error) {
        logger.error(`设备${device.id}测试出错:`, error);
        batchResults.failed++;
      } finally {
        executingPromises.delete(testPromise);
      }
    });
    
    // 启动初始批次
    for (let i = 0; i < Math.min(maxConcurrent, devices.length); i++) {
      if (shouldStopTest()) break;
      startedPromises.push(devicePromises[i]());
    }
    
    // 启动剩余设备
    for (let i = maxConcurrent; i < devices.length; i++) {
      if (shouldStopTest()) break;
      
      while (executingPromises.size >= maxConcurrent && !shouldStopTest()) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      
      if (!shouldStopTest()) {
        startedPromises.push(devicePromises[i]());
      }
    }
    
    await Promise.allSettled(startedPromises);

    batchResults.deviceResults = allResults;
    batchResults.progress = 100;

  } catch (error) {
    logger.error('并发测试过程中出错:', error);
    batchResults.message = `测试执行出错: ${error.message}`;
  } finally {
    batchResults.endTime = new Date();
    
    if (shouldStopTest()) {
      batchResults.message = `测试已取消，完成: ${batchResults.deviceResults.length}/${devices.length} 台设备`;
      logger.info(`并发测试已取消: ${batchResults.message}`);
    } else {
      batchResults.message = `并发测试完成，成功: ${batchResults.success}，失败: ${batchResults.failed}，取消: ${batchResults.cancelled}`;
      logger.info(`并发测试完成: ${batchResults.message}`);
    }
    
    // 只有当没有设备在测试时才重置全局状态
    if (currentTestingDevices.size === 0) {
      isTesting = false;
      stopRequested = false;
    }
    
    currentTestPromises.clear();

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('test:batchComplete', batchResults);
    }

    return batchResults;
  }
}

/**
 * 停止测试
 */
async function stopTest(deviceIds = null) {
  if (!isTesting) {
    logger.info('没有正在进行的测试');
    return { success: true, message: '没有正在进行的测试' };
  }

  logger.info('停止测试请求已接收');
  stopRequested = true;

  try {
    // 停止本地音频播放
    audioPlayer.stop();
    logger.info('已停止本地音频播放');
    
    // 发送停止播放指令给设备
    logger.info('尝试发送停止播放指令给设备');
    const stopPlayConfig = functionTests['stopPlay'];
    
    if (stopPlayConfig && stopPlayConfig.hexCommand) {
      let devicesToStop = [];
      
      // 如果指定了设备ID，则只停止这些设备
      if (deviceIds && Array.isArray(deviceIds) && deviceIds.length > 0) {
        devicesToStop = [...currentTestingDevices.entries()]
          .filter(([id]) => deviceIds.includes(id))
          .map(([id, info]) => ({ id, ...info }));
      } else {
        // 否则停止所有正在测试的设备
        devicesToStop = [...currentTestingDevices.entries()]
          .map(([id, info]) => ({ id, ...info }));
      }
      
      if (devicesToStop.length > 0) {
        logger.info(`发送停止播放指令给 ${devicesToStop.length} 台设备: ${stopPlayConfig.hexCommand}`);
        
        // 并行发送停止指令给所有目标设备
        const stopCommands = devicesToStop.map(({ id, ip, port, mainWindow }) => async () => {
          try {
            logger.info(`向设备 ${id} (${ip}:${port}) 发送停止播放指令`);
            // 发送TCP停止播放指令
            const response = await communicator.sendHexCommand(
              ip, 
              port, 
              stopPlayConfig.hexCommand,
              stopPlayConfig.timeout
            );
            logger.info(`设备 ${id} 停止播放指令响应: ${response}`);
            
            // 更新数据库中的测试状态为取消
            try {
              await db.device.updateTestResult(
                id,
                'cancel',
                '测试已取消',
                [],
                '',
                0
              );
              logger.info(`设备${id}的测试取消状态已保存到数据库`);
            } catch (dbError) {
              logger.error(`设备${id} - 保存测试取消状态到数据库失败:`, dbError);
            }
            
            // 发送停止测试事件到前端
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('test:deviceComplete', {
                deviceId: id,
                deviceIp: ip,
                status: 'cancelled',
                progress: 0
              });
            }
          } catch (error) {
            logger.error(`向设备 ${id} (${ip}:${port}) 发送停止指令失败:`, error);
          }
        });
        
        // 执行所有停止指令
        await Promise.all(stopCommands.map(cmd => cmd()));
      }
    }
    
    await new Promise(resolve => setTimeout(resolve, 100));
    
    const promises = [...currentTestPromises];
    currentTestPromises.clear();
    
    for (const promise of promises) {
      try {
        if (promise.cancel && typeof promise.cancel === 'function') {
          promise.cancel();
        }
      } catch (error) {
        logger.warn('取消测试Promise时出错:', error.message);
      }
    }

    // 如果是停止所有测试，则重置状态
    if (!deviceIds || deviceIds.length === 0) {
      isTesting = false;
      stopRequested = false;
      currentTestingDevices.clear();
      
      if (httpServer) {
        await httpServer.stop();
        httpServer = null;
      }
    } else {
      // 如果是停止部分设备，只从currentTestingDevices中移除这些设备
      deviceIds.forEach(id => {
        currentTestingDevices.delete(id);
      });
      
      // 如果没有设备在测试了，重置全局状态
      if (currentTestingDevices.size === 0) {
        isTesting = false;
        stopRequested = false;
        
        if (httpServer) {
          await httpServer.stop();
          httpServer = null;
        }
      }
    }
    
    logger.info('测试已成功停止');
    return { success: true, message: '测试已成功停止' };
    
  } catch (error) {
    logger.error('停止测试时出错:', error);
    return { success: false, error: error.message };
  }
}

/**
 * 获取可用的测试功能列表
 */
function getAvailableFunctions() {
  const functions = [];
  
  for (const [key, config] of Object.entries(functionTests)) {
    functions.push({
      id: key,
      name: config.name,
      description: config.description,
      hexCommand: config.hexCommand,
      timeout: config.timeout
    });
  }
  
  return functions;
}

/**
 * 开始简单测试（兼容旧版本调用）
 */
async function startTest(deviceIds, mainWindow = null) {
  console.log('testManager.startTest - 传入的mainWindow参数:', !!mainWindow ? '已提供窗口引用' : '未提供窗口引用');
  
  if (!mainWindow) {
    const { BrowserWindow } = require('electron');
    mainWindow = BrowserWindow.getFocusedWindow();
    console.log('testManager.startTest - 尝试获取焦点窗口:', !!mainWindow ? '获取成功' : '获取失败');
  }
  
  console.log('testManager.startTest - mainWindow对象状态:', {
    isNull: mainWindow === null,
    isUndefined: mainWindow === undefined,
    hasWebContents: mainWindow && !!mainWindow.webContents
  });
  
  return await startBatchTest(deviceIds, defaultTestOrder, mainWindow, 1);
}

module.exports = {
  startBatchTest,
  startTest,
  stopTest,
  getAvailableFunctions,
  functionTests,
  defaultTestOrder,
  errorCodeMap, // 导出错误码映射表，供其他地方使用
  getHttpServer: () => httpServer,
  initializeHttpServer,
  validateDevice,
  logTestStep,
  formatErrorMessage,
  identifyErrorCode
};