// main.js - Electron 主进程入口文件:创建窗口，初始化数据库，设置IPC通信

const { app, BrowserWindow, ipcMain } = require('electron');// Electron核心模块
const path = require('path');  // Node.js路径模块
const DeviceDiscovery = require('./modules/deviceDiscovery');
const { register, unregister, setDeviceDiscoveryInstance } = require('./ipc/ipcMain');
const db = require('./db/db');           // 导入数据库
const logger = require('./modules/logger'); // 导入日志模块
const deviceManager = require('./modules/deviceManager'); // 导入设备管理器
const HttpServer = require('./modules/httpServer'); // 导入HTTP服务器模块

// 全局变量
let httpServer = null;
let mainWindow = null; // 添加这行

// 初始化数据库和日志
function init() {
  db.init();
  logger.info('应用启动，初始化完成');
}

// 初始化HTTP服务器
async function initHttpServer() {
  try {
    httpServer = new HttpServer();
    await httpServer.initialize(8099); // 使用8099端口
    logger.info('HTTP服务器初始化完成');
  } catch (error) {
    logger.error('HTTP服务器初始化失败:', error);
  }
}

// 应用生命周期
app.whenReady().then(async () => {
  init();               // 初始化
  
  // 初始化HTTP服务器
  await initHttpServer();
  
  // 创建设备发现实例并注入到IPC处理程序
  const deviceDiscovery = new DeviceDiscovery();
  setDeviceDiscoveryInstance(deviceDiscovery);
  
  // 在全局变量部分添加窗口引用
  let httpServer = null;
  let mainWindow = null; // 添加这行
  
  // 在app.whenReady()回调中修改
  register();           // 注册IPC事件处理程序
  mainWindow = createWindow(); // 保存全局窗口引用
  
  // 应用启动时自动开始设备发现
  deviceDiscovery.startDiscovery(mainWindow).catch(err => {
    logger.error('设备发现启动失败:', err);
  });
  
  // 应用启动时只进行一次设备连接检测
  deviceManager.checkAllDevicesOnStartup();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const newWindow = createWindow();
      // 如果重新激活应用，也需要启动设备发现
      const newDeviceDiscovery = new DeviceDiscovery();
      setDeviceDiscoveryInstance(newDeviceDiscovery);
      newDeviceDiscovery.startDiscovery(newWindow).catch(err => {
        logger.error('设备发现启动失败:', err);
      });
    }
  });
});

// 修改createWindow函数，使其返回主窗口引用
// 修改createWindow函数，添加响应式配置
function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1600,
    height: 850,
    minWidth: 1000,  // 设置最小宽度
    minHeight: 600,  // 设置最小高度
    autoHideMenuBar: true,  // 自动隐藏菜单栏
    enableLargerThanScreen: true,  // 允许窗口大于屏幕尺寸
    webPreferences: {
      preload: path.join(__dirname, '../preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: true
    },
    // 高DPI屏幕适配
    titleBarStyle: 'default',
    icon: path.join(__dirname, '../assets/icon.png')  // 可选：添加应用图标
  });

  // 启用页面缩放功能
  // 启用页面缩放功能
  mainWindow.webContents.setZoomFactor(1.0);  // 默认缩放比例
  mainWindow.webContents.setVisualZoomLevelLimits(1, 3);  // 限制缩放级别
  


  // 加载界面
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  // 开发模式自动打开开发者工具
  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools();
  }

  // 处理页面跳转
  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    const parsedUrl = new URL(navigationUrl);
    
    // 允许跳转到discover.html和discovery.html
    if (parsedUrl.pathname.endsWith('discovery.html')) {
      return;
    }
    
    // 阻止其他外部链接
    if (!parsedUrl.protocol.startsWith('file:')) {
      event.preventDefault();
    }
  });
  
  return mainWindow;
}

// 应用退出前清理
app.on('before-quit', async () => {
  logger.info('应用即将退出，正在清理资源...');
  
  // 停止HTTP服务器
  if (httpServer) {
    await httpServer.stop();
  }
  
  // 断开所有设备连接
  deviceManager.disconnectAllConnections();
  logger.info('资源清理完成，应用准备退出');
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 导出HTTP服务器实例供其他模块使用
module.exports.getHttpServer = () => httpServer;