// 文件功能：SQLite 数据库初始化及设备相关操作封装

const sqlite3 = require('sqlite3').verbose();// 引入SQLite3库
const path = require('path');  
const dbPath = path.join(__dirname, '../../testTool.db'); // 数据库文件路径 

// 文件：main/db/db.js

// 初始化数据库（创建表）
function init() {
  const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
      console.error('数据库初始化失败：', err.message);
    } else {
      console.log('数据库连接成功');
      
      // 先创建设备表 - 确保包含username和password字段
      db.run(`CREATE TABLE IF NOT EXISTS devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        ip TEXT NOT NULL,
        port INTEGER NOT NULL,
        username TEXT,      
        password TEXT,    
        device_code TEXT,
        tcpStatus BOOLEAN DEFAULT 0,  
        serialStatus BOOLEAN DEFAULT 0, 
        batch_id INTEGER, 
        is_del INTEGER DEFAULT 0, 
        testResult TEXT,  
        faulty_component TEXT,  
        failure_reason TEXT,    
        remark TEXT,         
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,  
        last_test_time TIMESTAMP, 
        progress INTEGER DEFAULT 0,
        FOREIGN KEY(batch_id) REFERENCES batches(id) ON DELETE SET NULL
      )`, function(err) {
        if (err) {
          console.error('创建设备表失败:', err.message);
        } else {
          console.log('设备表创建成功');
          // 检查并添加缺失的字段
          checkAndAddMissingColumns(db);
        }
      });

      // 创建配置字典表
      db.run(`CREATE TABLE IF NOT EXISTS dict (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key TEXT UNIQUE NOT NULL,
        value TEXT NOT NULL,
        description TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`, function(err) {
        if (err) {
          console.error('创建配置字典表失败:', err.message);
        } else {
          console.log('配置字典表创建成功');
          // 初始化默认本机IP配置
          db.run(`INSERT OR IGNORE INTO dict (key, value, description) VALUES ('local_ip', '127.0.0.1', '本机IP配置')`, function(err) {
            if (err) {
              console.error('初始化本机IP配置失败:', err.message);
            } else {
              console.log('本机IP配置初始化成功');
            }
          });
        }
      });
    }
  });
}

// 检查并添加缺失的字段 - 确保包含username和password
function checkAndAddMissingColumns(db) {
  const columnsToCheck = [
    { name: 'username', type: 'TEXT' },       // 添加这一行
    { name: 'password', type: 'TEXT' },       // 添加这一行
    { name: 'failure_reason', type: 'TEXT' },
    { name: 'remark', type: 'TEXT' },
    { name: 'progress', type: 'INTEGER DEFAULT 0' },
    { name: 'last_test_time', type: 'TIMESTAMP' },
    { name: 'rs485_port', type: 'TEXT' },
    { name: 'usb_port', type: 'TEXT' },
    { name: 'gateway', type: 'TEXT' },        // 添加这一行
    { name: 'subnetMask', type: 'TEXT' }      // 添加这一行
  ];
  
  // 先获取表的所有字段信息
  db.all(`PRAGMA table_info(devices)`, (err, rows) => {
    if (err) {
      console.error('获取表信息失败:', err.message);
      return;
    }
    
    // 提取现有字段名
    const existingColumns = rows.map(row => row.name);
    
    columnsToCheck.forEach(column => {
      if (!existingColumns.includes(column.name)) {
        // 字段不存在，添加字段
        db.run(`ALTER TABLE devices ADD COLUMN ${column.name} ${column.type}`, (err) => {
          if (err) {
            console.error(`添加字段 ${column.name} 失败:`, err.message);
          } else {
            console.log(`成功添加字段: ${column.name}`);
          }
        });
      } else {
        console.log(`字段 ${column.name} 已存在`);
      }
    });
  });
}

// 在文件末尾添加dict对象的操作方法
const dict = {
  // 获取配置值
  get: (key) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `SELECT value FROM dict WHERE key = ?`;
      db.get(sql, [key], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row ? row.value : null);
        }
        db.close();
      });
    });
  },

  // 设置配置值
  set: (key, value, description = null) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `INSERT OR REPLACE INTO dict (key, value, description, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)`;
      db.run(sql, [key, value, description], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.changes);
        }
        db.close();
      });
    });
  },

  // 获取所有配置
  getAll: () => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      db.all(`SELECT * FROM dict ORDER BY key`, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
        db.close();
      });
    });
  }
};

// 设备相关操作方法
const device = {
  // 添加设备
  add: (deviceInfo) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `INSERT INTO devices (name, ip, port, device_code, tcpStatus, serialStatus, batch_id, createdAt, username, password) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
      db.run(sql, [
        deviceInfo.name || null,
        deviceInfo.ip,
        deviceInfo.port,
        deviceInfo.device_code || null,
        deviceInfo.tcpStatus || 0,
        deviceInfo.serialStatus || 0,  // 修复：传入serialStatus
        deviceInfo.batch_id || null,   // 修复：传入batch_id
        deviceInfo.createdAt || null,  // 修复：传入createdAt
        deviceInfo.username || null,   // 修复：传入username
        deviceInfo.password || null    // 修复：传入password
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.lastID);
        }
        db.close();
      });
    });
  },

  // 更新设备信息
  updateDevice: (deviceInfo) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      // 修复：添加逗号分隔字段
      const sql = `UPDATE devices SET name = ?, ip = ?, port = ?, device_code = ?, batch_id = ?, progress = ?, username = ?, password = ? WHERE id = ?`;
      db.run(sql, [
        deviceInfo.name || null,
        deviceInfo.ip,
        deviceInfo.port,
        deviceInfo.device_code || null,
        deviceInfo.batch_id || null,
        deviceInfo.progress || 0,
        deviceInfo.username || null,
        deviceInfo.password || null,
        deviceInfo.id
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.changes);
        }
        db.close();
      });
    });
  },

  // 获取所有设备
  getAll: () => {
    return new Promise((resolve, reject) => {  //异步操作
      const db = new sqlite3.Database(dbPath);  //数据库连接
      db.all(`SELECT * FROM devices WHERE is_del = 0 ORDER BY id DESC`, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
        db.close();
      });
    });
  },

  // 分页获取设备
  getByPage: (page = 1, pageSize = 10) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const offset = (page - 1) * pageSize;
      db.all(`SELECT * FROM devices WHERE is_del = 0 ORDER BY id DESC LIMIT ? OFFSET ?`, [pageSize, offset], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
        db.close();
      });
    });
  },

  // 更新设备编码
  updateDeviceCode: (deviceId, deviceCode) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `UPDATE devices SET device_code = ? WHERE id = ?`;
      db.run(sql, [deviceCode, deviceId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.changes);
        }
        db.close();
      });
    });
  },

  // 通过设备编码获取所有设备信息
  getAllByDeviceCode: (deviceCode) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `SELECT * FROM devices WHERE device_code = ? AND is_del = 0`;
      db.all(sql, [deviceCode], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
        db.close();
      });
    });
  },

  // 批量更新设备IP信息
  batchUpdateIpByDeviceCode: (deviceCode, ip, port, gateway, subnetMask) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `UPDATE devices SET ip = ?, port = ?, gateway = ?, subnetMask = ? WHERE device_code = ? AND is_del = 0`;
      db.run(sql, [ip, port, gateway, subnetMask, deviceCode], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.changes);
        }
        db.close();
      });
    });
  },

  // 更新设备状态
  updateDeviceStatus: (deviceId, tcpStatus) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `UPDATE devices SET tcpStatus = ? WHERE id = ?`;
      db.run(sql, [tcpStatus ? 1 : 0, deviceId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.changes);
        }
        db.close();
      });
    });
  },

  // 更新测试结果（包含故障器件、失败原因和备注）
  updateTestResult: (deviceId, testResult, failureReason = '', faultyComponents = [], remark = '', progress = 100) => 
  new Promise((resolve, reject) => {

      const db = new sqlite3.Database(dbPath);
      
      console.log('更新测试结果参数:', { deviceId, testResult, progress });
      
      // 如果测试结果为"通过"，清空失败相关字段
      let finalFailureReason = failureReason;
      let finalFaultyComponents = faultyComponents;
      let finalRemark = remark;
      
      if (testResult === 'pass') {
        // 测试结果为通过时，强制设置为null
        finalFailureReason = null;
        finalFaultyComponents = null;
        finalRemark = null;
      }
      
      // 如果finalFaultyComponents为null，直接传递null给数据库
      const faultyComponentsJson = finalFaultyComponents !== null ? JSON.stringify(finalFaultyComponents) : null;
      
      // 修复：添加faulty_component字段的更新
      // 使用JavaScript的Date对象获取当前时间（北京时间）
      const currentTime = new Date().toISOString();
      const sql = `UPDATE devices SET testResult = ?, failure_reason = ?, faulty_component = ?, remark = ?, progress = ?, last_test_time = ? WHERE id = ?`;
      
      // 修复：添加faultyComponentsJson参数
      const params = [testResult, finalFailureReason, faultyComponentsJson, finalRemark, progress, currentTime, deviceId];
      
      console.log('执行SQL:', sql);
      console.log('参数:', params);
      
      db.run(sql, params, function(err) {
        if (err) {
          console.error('更新测试结果失败:', err);
          reject(err);
        } else {
          console.log(`设备 ${deviceId} 测试结果更新成功，影响行数: ${this.changes}`);
          if (this.changes === 0) {
            console.warn(`警告：设备 ${deviceId} 可能不存在或未更新`);
          }
          resolve(this.changes);
        }
        db.close();
      });

    }),
  

  // 获取设备测试结果详情
  getTestResultDetail: (deviceId) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      // 修复SQL语句语法错误
      const sql = `SELECT testResult, failure_reason, faulty_component, remark FROM devices WHERE id = ?`;
      db.get(sql, [deviceId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          if (row) {
            // 解析故障器件JSON字符串为数组（如果为null则返回空数组）
            const faultyComponents = row.faulty_component ? JSON.parse(row.faulty_component) : [];
            
            const result = {
              testResult: row.testResult,
              failureReason: row.failure_reason || '', // 如果为null则返回空字符串
              faultyComponents: faultyComponents,
              remark: row.remark || '' // 如果为null则返回空字符串
            };
            resolve(result);
          } else {
            resolve(null);
          }
        }
        db.close();
      });
    });
  },

  // 删除设备（软删除）
  deleteDevice: (deviceId) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `UPDATE devices SET is_del = 1 WHERE id = ?`;
      db.run(sql, [deviceId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.changes);
        }
        db.close();
      });
    });
  }
};

// 更新导出，添加device和dict模块
module.exports = {
  init,
  device,
  dict
};