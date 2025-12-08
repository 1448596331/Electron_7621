// ipcMain.js
const { ipcMain } = require('electron');
const deviceManager = require('../modules/deviceManager');
const testManager = require('../modules/testManager');
const { getSerialPorts } = require('../modules/communicator');
const DeviceDiscovery = require('../modules/deviceDiscovery');
const os = require('os'); // 添加os模块导入
const sqlite3 = require('sqlite3').verbose(); // 添加sqlite3导入
const path = require('path');
const dbPath = path.join(__dirname, '../../testTool.db'); // 数据库文件路径
// 在文件顶部导入exportManager
const exportManager = require('../modules/exportManager');
const SerialPort = require('serialport'); // 添加SerialPort导入
// 导入串口通信模块
const serialCommunicator = require('../modules/serialCommunicator');



// 创建数据库连接
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('数据库连接失败:', err.message);
  } else {
    console.log('成功连接到SQLite数据库');
  }
});



// 在文件顶部引入批次模块
const { device, batch, dict } = require('../db/db');

// 设备发现实例（将从main.js注入）
let deviceDiscovery = null;

// 设置设备发现实例的方法
function setDeviceDiscoveryInstance(instance) {
  deviceDiscovery = instance;
}

function register() {
  // 添加设备（包含批次ID传递）
  ipcMain.handle('device:add', async (event, deviceInfo) => {
    try {
      console.log('添加设备:', deviceInfo);
      
      // 参数验证
      if (!deviceInfo.ip || deviceInfo.port === null || deviceInfo.port === '') {
        return { success: false, error: 'IP地址和端口为必填项' };
      }
      
      // IP格式验证
      const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
      if (!ipRegex.test(deviceInfo.ip)) {
        return { success: false, error: 'IP地址格式不正确' };
      }
      
      // 端口范围验证
      const port = parseInt(deviceInfo.port);
      if (isNaN(port) || port < 1 || port > 65535) {
        return { success: false, error: '端口号必须在1-65535之间' };
      }
      
      const deviceId = await deviceManager.addDevice({
        ...deviceInfo,
        port: port,
        batch_id: deviceInfo.batch // 确保批次ID正确传递
      });
      
      return { success: true, deviceId };
    } catch (error) {
      console.error('添加设备失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 获取所有设备（只保留一份）
  ipcMain.handle('device:getAll', async () => {
    try {
      const devices = await deviceManager.getAllDevices();
      return devices;
    } catch (error) {
      console.error('获取设备列表失败:', error);
      return [];
    }
  });

  // 分页获取设备（只保留一份）
  ipcMain.handle('device:getByPage', async (event, { page, pageSize }) => {
    try {
      console.log('分页获取设备:', { page, pageSize });
      const result = await deviceManager.getDevicesByPage(page, pageSize);
      return { success: true, ...result };
    } catch (error) {
      console.error('分页获取设备失败:', error);
      return { success: false, error: error.message, total: 0, list: [] };
    }
  });

  // 设备管理：更新设备
  ipcMain.handle('device:update', async (event, deviceInfo) => {
    try {
      console.log('更新设备:', deviceInfo);
      
      if (!deviceInfo.id) {
        return { success: false, error: '设备ID不能为空' };
      }
      
      // 参数验证
      if (!deviceInfo.ip || !deviceInfo.port) {
        return { success: false, error: 'IP地址和端口为必填项' };
      }
      
      const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
      if (!ipRegex.test(deviceInfo.ip)) {
        return { success: false, error: 'IP地址格式不正确' };
      }
      
      const port = parseInt(deviceInfo.port);
      if (isNaN(port) || port < 1 || port > 65535) {
        return { success: false, error: '端口号必须在1-65535之间' };
      }
      
      const result = await deviceManager.updateDevice({
        ...deviceInfo,
        port: port
      });
      
      return { success: true, result };
    } catch (error) {
      console.error('更新设备失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 设备管理：删除设备
  ipcMain.handle('device:delete', async (event, deviceId) => {
    try {
      console.log('删除设备:', deviceId);
      
      if (!deviceId) {
        return { success: false, error: '设备ID不能为空' };
      }
      
      const result = await deviceManager.deleteDevice(deviceId);
      return { success: true, result };
    } catch (error) {
      console.error('删除设备失败:', error);
      return { success: false, error: error.message };
    }
  }),

 
  // 更新测试结果
  // 更新测试结果
  ipcMain.handle('device:updateTestResult', async (event, testResultData) => {
    try {
      const { deviceId, testResult, failureReason, faultyComponents, remark } = testResultData;
      // 修复：将db.device.updateTestResult改为device.updateTestResult
      const result = await device.updateTestResult(deviceId, testResult, failureReason, faultyComponents, remark);
      return { success: true, data: result };
    } catch (error) {
      console.error('更新测试结果失败:', error);
      return { success: false, error: error.message };
    }
  });


  // 获取测试结果详情
  ipcMain.handle('device:getTestResultDetail', async (event, deviceId) => {
    try {
      console.log('获取测试结果详情:', deviceId);
      
      if (!deviceId) {
        return { success: false, error: '设备ID不能为空' };
      }
      
      const result = await device.getTestResultDetail(deviceId);
      return { 
        success: true, 
        detail: result 
      };
    } catch (error) {
      console.error('获取测试结果详情失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 测试流程：开始测试
  ipcMain.handle('test:start', async (event, deviceIds) => {
    try {
      console.log('开始测试设备:', deviceIds);
      
      if (!deviceIds || !Array.isArray(deviceIds) || deviceIds.length === 0) {
        return { success: false, error: '请选择要测试的设备' };
      }
      
      // 获取当前窗口
      const { BrowserWindow } = require('electron');
      const mainWindow = BrowserWindow.fromWebContents(event.sender);
      
      await testManager.startTest(deviceIds, mainWindow);
      return { success: true };
    } catch (error) {
      console.error('开始测试失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 测试流程：停止测试
  ipcMain.handle('test:stop', async () => {
    try {
      console.log('停止测试');
      await testManager.stopTest();
      return { success: true };
    } catch (error) {
      console.error('停止测试失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 设备发现：开始发现设备
  ipcMain.handle('device:startDiscovery', async (event) => {
    try {
      const mainWindow = require('electron').BrowserWindow.getFocusedWindow();  // 获取当前主窗口
      const result = await deviceDiscovery.startDiscovery(mainWindow);
      return result;
    } catch (error) {
      console.error('开始设备发现失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 修改获取发现设备列表的IPC处理程序
  ipcMain.handle('device:getDiscoveredDevices', async () => {
    try {
      if (!deviceDiscovery) {
        // 如果实例不存在，创建一个临时实例并返回空列表
        deviceDiscovery = new DeviceDiscovery();
        return { success: true, devices: [] };
      }
      const devices = deviceDiscovery.getDiscoveredDevices();
      return { success: true, devices };
    } catch (error) {
      console.error('获取发现设备列表失败:', error);
      return { success: false, error: error.message, devices: [] };
    }
  });

  // 设备管理：批量添加设备
  ipcMain.handle('device:batchAdd', async (event, devices) => {
    try {
      console.log('批量添加设备:', devices.length);
      
      if (!devices || !Array.isArray(devices) || devices.length === 0) {
        return { success: false, error: '请选择要添加的设备' };
      }
      
      const results = await deviceManager.batchAddDevices(devices);
      return results;
    } catch (error) {
      console.error('批量添加设备失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 添加刷新设备列表的IPC事件处理程序
  ipcMain.handle('refreshDeviceList', async () => {
    try {
      // 通知所有窗口刷新设备列表
      const { BrowserWindow } = require('electron');
      const allWindows = BrowserWindow.getAllWindows();
      allWindows.forEach(window => {
        window.webContents.send('deviceListUpdated');
      });
      return { success: true };
    } catch (error) {
      console.error('刷新设备列表失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 设备发现：停止发现设备
  ipcMain.handle('device:stopDiscovery', async () => {
    try {
      deviceDiscovery.stopDiscovery();
      return { success: true };
    } catch (error) {
      console.error('停止设备发现失败:', error);
      return { success: false, error: error.message };
    }
  });

    
  // 批次管理：获取所有批次
  ipcMain.handle('batch:getAll', async () => {
    try {
      const batches = await batch.getAll();
      return { success: true, batches };
    } catch (error) {
      console.error('获取批次列表失败:', error);
      return { success: false, error: error.message, batches: [] };
    }
  });

  // 批量测试相关IPC事件
  ipcMain.handle('test:startBatch', async (event, deviceIds, testOrder, maxConcurrent = 3) => {
    try {
      const { BrowserWindow } = require('electron');
      const mainWindow = BrowserWindow.getFocusedWindow();
      return await testManager.startBatchTest(deviceIds, testOrder, mainWindow, maxConcurrent);
    } catch (error) {
      console.error('开始批量测试失败:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('test:getFunctions', async () => {
    try {
      return testManager.getAvailableFunctions();
    } catch (error) {
      console.error('获取测试功能列表失败:', error);
      return { success: false, error: error.message };
    }
  });

    // 监听设备测试进度事件
  ipcMain.on('test:deviceProgress', (event, data) => {
    const { BrowserWindow } = require('electron');
    const mainWindow = BrowserWindow.getFocusedWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {    // 检查窗口是否有效
      mainWindow.webContents.send('test:deviceProgress', data);
    }
  });

  // 监听批量测试进度事件
  ipcMain.on('test:batchProgress', (event, data) => {
    const { BrowserWindow } = require('electron');
    const mainWindow = BrowserWindow.getFocusedWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('test:batchProgress', data);
    }
  });

  // 监听批量测试完成事件
  ipcMain.on('test:batchComplete', (event, data) => {
    const { BrowserWindow } = require('electron');
    const mainWindow = BrowserWindow.getFocusedWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('test:batchComplete', data);
    }
  });

    // 获取网络接口列表 - 与渲染进程匹配的版本
  ipcMain.handle('system:getNetworkInterfaces', async () => {
    try {
      const networkInterfaces = os.networkInterfaces();
      const interfaces = [];
      
      // 遍历所有网络接口
      for (const [name, addresses] of Object.entries(networkInterfaces)) {
        for (const address of addresses) {
          // 只获取IPv4地址，且不是内部地址
          if (address.family === 'IPv4' && !address.internal) {
            interfaces.push({
              name: name,
              address: address.address,
              family: address.family,
              internal: address.internal
            });
          }
        }
      }
      
      console.log('获取到的网络接口数量:', interfaces.length);
      return interfaces; // 直接返回数组，而不是对象
    } catch (error) {
      console.error('获取网络接口失败:', error);
      return []; // 返回空数组而不是null
    }
  });

  // 获取当前配置的本机IP
  ipcMain.handle('config:getLocalIP', async () => {
    try {
      const localIP = await dict.get('local_ip');
      return { 
        success: true, 
        localIP: localIP || '127.0.0.1' 
      };
    } catch (error) {
      console.error('获取本机IP配置失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 设置本机IP配置
  ipcMain.handle('config:setLocalIP', async (event, { ip }) => {
    try {
      // IP地址格式验证
      const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
      if (!ipRegex.test(ip)) {
        return { success: false, error: 'IP地址格式不正确' };
      }
      
      await dict.set('local_ip', ip, '本机IP配置');
      console.log('本机IP配置已更新:', ip);
      return { success: true };
    } catch (error) {
      console.error('设置本机IP配置失败:', error);
      return { success: false, error: error.message };
    }
  });


     // 获取可用串口列表 - 优化版本（返回完整端口信息）
  ipcMain.handle('get-available-ports', async () => {
    try {
      console.log('开始获取可用串口列表...');
      
      // 使用serialCommunicator模块中的getAvailablePorts函数
      const ports = await serialCommunicator.getAvailablePorts();
      
      console.log('获取到的原始串口数据:', ports);
      
      // 提取端口路径列表
      const portPaths = ports.map(port => port.path).filter(path => path && path.trim() !== '');
      
      console.log('获取到的串口数量:', portPaths.length);
      console.log('可用串口列表:', portPaths);
      
      return portPaths;
    } catch (error) {
      console.error('获取串口列表失败:', error);
      console.error('错误详情:', error.stack);
      return [];
    }
  });
  // 获取系统配置 - 修复版本
  ipcMain.handle('get-system-config', async () => {
    try {
      return new Promise((resolve, reject) => {
        // 使用db.all获取多条记录
        db.all('SELECT * FROM dict WHERE key IN (?, ?)', ['local_ip', 'rs485_port'], (err, rows) => {
          if (err) {
            console.error('查询系统配置失败:', err);
            resolve({}); // 返回空对象而不是null
            return;
          }
          
          const result = {};
          if (rows && rows.length > 0) {
            rows.forEach(item => {
              if (item.key === 'local_ip') result.localIP = item.value;
              if (item.key === 'rs485_port') result.rs485Port = item.value;
            });
          }
          console.log('获取系统配置成功:', result);
          resolve(result);
        });
      });
    } catch (error) {
      console.error('获取系统配置失败:', error);
      return {};
    }
  });


   // 保存系统配置 - 修复版本
  ipcMain.handle('save-system-config', async (event, configData) => {
    try {
      return new Promise((resolve, reject) => {
        // 保存本地IP配置
        const stmtLocalIP = db.prepare('INSERT OR REPLACE INTO dict (key, value, description) VALUES (?, ?, ?)');
        stmtLocalIP.run('local_ip', configData.localIP || '', '本机IP配置', (err) => {
          if (err) {
            console.error('保存本地IP配置失败:', err);
            resolve({ success: false, error: err.message });
            return;
          }
          
          // 保存RS485串口配置
          const stmtRS485 = db.prepare('INSERT OR REPLACE INTO dict (key, value, description) VALUES (?, ?, ?)');
          stmtRS485.run('rs485_port', configData.rs485Port || '', 'RS485串口配置', (err) => {
            if (err) {
              console.error('保存RS485串口配置失败:', err);
              resolve({ success: false, error: err.message });
              return;
            }
            
            console.log('系统配置保存成功:', configData);
            resolve({ success: true });
          });
        });
      });
    } catch (error) {
      console.error('保存系统配置失败:', error);
      return { success: false, error: error.message };
    }
  });



     

  // 错误处理：处理未捕获的Promise拒绝
  process.on('unhandledRejection', (error) => {
    console.error('未处理的Promise拒绝:', error);
  });

  // 错误处理：处理未捕获的异常
  process.on('uncaughtException', (error) => {
    console.error('未捕获的异常:', error);
  });
}
// 处理设备信息导出到Excel
ipcMain.handle('export:devicesToExcel', async (event) => {
  try {
    const result = await exportManager.exportDevicesToExcel();
    return { success: true, filePath: result };
  } catch (error) {
    console.error('导出设备信息到Excel失败:', error);
    return { success: false, error: error.message };
  }
});

// 导出所有设备信息\ n
ipcMain.handle('export:allDevices', async (event) => {
  try {
    const result = await exportManager.exportDevicesToExcel();
    return result;
  } catch (error) {
    return {
      success: false,
      message: `导出失败: ${error.message}`,
      error: error.message
    };
  }
});

// 导出选中的设备信息
ipcMain.handle('export:selectedDevices', async (event, deviceIds) => {
  try {
    const result = await exportManager.exportSelectedDevicesToExcel(deviceIds);
    return result;
  } catch (error) {
    return {
      success: false,
      message: `导出失败: ${error.message}`,
      error: error.message
    };
  }
});



// 注销所有IPC事件（用于应用退出时清理）
function unregister() {
  const handlers = [
    'device:add',
    'device:getAll', 
    'device:getByPage', 
    'device:update',
    'device:delete',
    'serial:getPorts',
    'test:start',
    'test:stop',
    'batch:getAll',
    'test:startBatch',
    'test:getFunctions',
    'config:getLocalIP',
    'config:setLocalIP',
    'getNetworkInterfaces',
    'getAvailablePorts', 
    'getSystemConfig',
    'saveSystemConfig'
  ];

  handlers.forEach(handler => {
    ipcMain.removeHandler(handler);
  });
  
  // 移除事件监听器
  ipcMain.removeAllListeners('test:deviceProgress');
  ipcMain.removeAllListeners('test:batchProgress');
  ipcMain.removeAllListeners('test:batchComplete');
  
  console.log('IPC事件已注销');
}

module.exports = { register, unregister, setDeviceDiscoveryInstance };