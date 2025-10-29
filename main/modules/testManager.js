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


// 全局变量
let httpServer = null;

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
 * 支持停止检查的延迟函数
 */
function delayWithStopCheck(ms) {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const checkInterval = 100;
    
    const intervalId = setInterval(() => {
      if (shouldStopTest()) {
        clearInterval(intervalId);
        resolve();
        return;
      }
      
      if (Date.now() - startTime >= ms) {
        clearInterval(intervalId);
        resolve();
      }
    }, checkInterval);
  });
}

/**
 * 检查是否请求停止测试
 */
function shouldStopTest() {
  return stopRequested;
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
  
  stepResults.push({
    step: 0,
    action: '播放音频',
    command: functionConfig.hexCommand,
    response: playResponse || '无响应',
    success: true
  });
  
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
      
      stepResults.push({
        step: stepNumber,
        action: `调节音量至${volumeLevel}`,
        command: hexCommand,
        response: response || '无响应',
        success: true
      });
      
      // 如果不是最后一步，等待间隔
      if (i < functionConfig.volumeSequence.length - 1) {
        logger.info(`等待${functionConfig.stepInterval}ms后执行下一步...`);
        await delayWithStopCheck(functionConfig.stepInterval);
      }
      
    } catch (error) {
      logger.error(`第${stepNumber}步音量调节失败: ${error.message}`);
      stepResults.push({
        step: stepNumber,
        action: `调节音量至${volumeLevel}`,
        command: hexCommand,
        response: error.message,
        success: false
      });
      throw error;
    }
  }
  
  logger.info(`音频播放和音量调节完成: ${functionConfig.volumeSequence.join('->')}`);
  
  return {
    success: true,
    command: '音频播放和音量调节序列',
    response: `完成音频播放和音量调节: ${functionConfig.volumeSequence.join('->')}`,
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
      expected: expectedResponse
    });
    
    if (!responseMatch) {
      throw new Error(`audio in打开指令响应不匹配，期望: ${expectedResponse}，实际: ${audioInResponse}`);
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
      success: true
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
      expected: expectedResponse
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
      success: clearResult.success
    });
    
    if (!clearResult.success) {
      logger.warn('清空录音文件时出现警告，但测试继续执行');
    }
    
    logger.info('audio in完整流程测试完成');
    
    return {
      success: true,
      command: 'audio in完整流程',
      response: '测试完成',
      stepResults: stepResults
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
        success: false
      });
    }
    
    return {
      success: false,
      command: 'audio in完整流程测试',
      response: error.message,
      stepResults: stepResults
    };
  }
}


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
        success: true
      });
      
      // 如果不是最后一步，等待间隔
      if (i < functionConfig.relaySequence.length - 1) {
        logger.info(`等待${functionConfig.stepInterval}ms后执行下一步...`);
        await delayWithStopCheck(functionConfig.stepInterval);
      }
      
    } catch (error) {
      logger.error(`第${stepNumber}步继电器控制失败: ${error.message}`);
      stepResults.push({
        step: stepNumber,
        action: `控制继电器至${relayState}`,
        command: hexCommand,
        response: error.message,
        success: false
      });
      throw error;
    }
  }

  logger.info(`继电器控制完成: ${functionConfig.relaySequence.join('->')}`);

  return {
    success: true,
    command: '继电器控制序列',
    response: `完成继电器控制: ${functionConfig.relaySequence.join('->')}`,
    stepResults: stepResults
  };
}







/**
 * 执行单个功能测试
 */
async function executeFunctionTest(device, functionConfig) {
  logger.info(`执行功能测试: ${functionConfig.name} - 设备: ${device.ip}:${device.port}`);
  
  let hexCommand = functionConfig.hexCommand;
  
  // 如果是录音采集功能，确保HTTP服务器已启动
  if (functionConfig.id === 'MicRecord' && functionConfig.uploadEnabled) {
    try {
      await initializeHttpServer();
      logger.info('HTTP服务器已启动，准备接收录音文件上传');
    } catch (error) {
      logger.error('录音采集功能需要HTTP服务器，但启动失败:', error);
      throw new Error(`录音采集功能初始化失败: ${error.message}`);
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
  
  // 检查指令是否为空
  if (!hexCommand) {
    throw new Error(`功能 ${functionConfig.name} 的指令为空，无法执行`);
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
      throw new Error(`响应不匹配，期望: ${functionConfig.expectedResponse}，实际: ${response}`);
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
    uploadInfo: uploadInfo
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
    mainWindowValid: !!(mainWindow && !mainWindow.isDestroyed())
  });
  
  if (shouldStopTest()) {
    logger.info(`设备 ${device.ip} 测试已取消（停止请求）`);
    return {
      deviceId: device.id,
      deviceIp: device.ip,
      progress: 0,
      status: 'cancelled',
      functionResults: [],
      startTime: new Date(),
      endTime: new Date(),
      message: '测试已取消'
    };
  }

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
      throw new Error(`设备 ${device.ip}:${device.port} TCP连接失败`);
    }

    // TCP连接验证后发送进度更新
    currentStep++;
    testResults.progress = Math.round(currentStep * stepProgress);
    
    console.log(`设备${device.ip} - TCP连接验证完成，进度更新为${testResults.progress}%，准备发送进度事件`);
    
    if (mainWindow && !mainWindow.isDestroyed()) {
      console.log(`设备${device.ip} - mainWindow有效，正在发送test:deviceProgress事件`);
      mainWindow.webContents.send('test:deviceProgress', {
        ...testResults,
        message: 'TCP连接验证通过',
        currentFunction: 'TCP连接验证'
      });
      console.log(`设备${device.ip} - 进度事件发送完成`);
    } else {
      console.warn(`设备${device.ip} - 无法发送进度事件：mainWindow无效或已销毁`);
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

      // 功能间隔等待（在前一个功能完成后）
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

      // 执行功能测试
      logger.info(`开始执行功能测试: ${functionConfig.name}`);
      const functionResult = await executeFunctionTest(device, functionConfig);
      testResults.functionResults.push({
        functionName: functionConfig.name,
        ...functionResult
      });

      // 功能测试完成后发送进度更新
      currentStep++;
      testResults.progress = Math.round(currentStep * stepProgress);
      
      console.log(`设备${device.ip} - ${functionConfig.name}完成，进度更新为${testResults.progress}%，准备发送进度事件`);
      
      if (mainWindow && !mainWindow.isDestroyed()) {
        console.log(`设备${device.ip} - mainWindow有效，正在发送test:deviceProgress事件`);
        mainWindow.webContents.send('test:deviceProgress', {
          ...testResults,
          message: `${functionConfig.name}测试完成`,
          currentFunction: functionConfig.name
        });
        console.log(`设备${device.ip} - 进度事件发送完成`);
      } else {
        console.warn(`设备${device.ip} - 无法发送进度事件：mainWindow无效或已销毁`);
      }
    }

    // 3. 测试完成
    testResults.status = 'success';
    testResults.progress = 100;
    testResults.endTime = new Date();
    testResults.message = '所有功能测试完成';

    logger.info(`设备 ${device.ip} 测试完成，共测试 ${testOrder.length} 个功能`);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('test:deviceProgress', testResults);
    }

    return testResults;

  } catch (error) {
    if (error.message === '测试已取消') {
      testResults.status = 'cancelled';
      testResults.message = '测试已取消';
    } else {
      testResults.status = 'error';
      testResults.message = error.message;
    }
    
    testResults.endTime = new Date();

    logger.info(`设备 ${device.ip} 测试结束：${testResults.message}`);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('test:deviceProgress', testResults);
    }

    return testResults;
  }
}

/**
 * 开始多设备并发测试
 */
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

    const devicePromises = devices.map(device => {
      return async () => {
        while (executingPromises.size >= maxConcurrent && !shouldStopTest()) {
          await new Promise(resolve => setTimeout(resolve, 10));
        }

        if (shouldStopTest()) {
          return {
            deviceId: device.id,
            deviceIp: device.ip,
            status: 'cancelled',
            message: '测试已取消'
          };
        }
        
        const testPromise = runDeviceTest(device, testOrder, mainWindow)
          .then(result => {
            executingPromises.delete(testPromise);
            currentTestPromises.delete(testPromise);
            
            allResults.push(result);
            
            if (result.status === 'success') {
              batchResults.success++;
            } else if (result.status === 'cancelled') {
              batchResults.cancelled++;
            } else {
              batchResults.failed++;
            }

            batchResults.deviceResults.push(result);
            
            if (mainWindow && !mainWindow.isDestroyed()) {
              const completed = batchResults.deviceResults.length;
              batchResults.progress = Math.round((completed / batchResults.total) * 100);
              
              mainWindow.webContents.send('test:batchProgress', {
                ...batchResults,
                message: `已完成 ${completed}/${batchResults.total} 台设备测试`
              });
            }
            
            return result;
          });

        executingPromises.add(testPromise);
        currentTestPromises.add(testPromise);
        return testPromise;
      };
    });

    const startedPromises = [];
    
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

    isTesting = false;
    currentTestPromises.clear();

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('test:batchComplete', batchResults);
    }

    return batchResults;
  }
}

/**
 * 停止所有正在进行的测试
 */
async function stopTest() {
  if (!isTesting) {
    logger.info('没有正在进行的测试');
    return { success: true, message: '没有正在进行的测试' };
  }

  logger.info('停止测试请求已接收');
  stopRequested = true;

  try {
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

    isTesting = false;
    stopRequested = false;
    
    if (httpServer) {
      await httpServer.stop();
      httpServer = null;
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
  getHttpServer: () => httpServer,
  initializeHttpServer
};