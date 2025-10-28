// 文件功能：SQLite 数据库初始化及设备相关操作封装

const sqlite3 = require('sqlite3').verbose();// 引入SQLite3库
const path = require('path');  
const dbPath = path.join(__dirname, '../../testTool.db'); // 数据库文件路径 

// 初始化数据库（创建表）
function init() {
  const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
      console.error('数据库初始化失败：', err.message);
    } else {
      console.log('数据库连接成功');
      // 创建设备表
      db.run(`CREATE TABLE IF NOT EXISTS devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        ip TEXT NOT NULL,
        port INTEGER NOT NULL,
        device_code TEXT,
        tcpStatus BOOLEAN DEFAULT 0,  
        serialStatus BOOLEAN DEFAULT 0, 
        batch_id INTEGER, 
        is_del INTEGER DEFAULT 0, 
        testResult TEXT,  
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,  
        last_test_time TIMESTAMP,  
        FOREIGN KEY(batch_id) REFERENCES batches(id) ON DELETE SET NULL
      )`, function(err) {
        if (err) {
          console.error('创建设备表失败:', err.message);
        } else {
          console.log('设备表创建成功');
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
      const sql = `INSERT INTO devices (name, ip, port, device_code, tcpStatus, serialStatus, batch_id,createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
      db.run(sql, [
        deviceInfo.name || null,
        deviceInfo.ip,
        deviceInfo.port,
        deviceInfo.device_code || null,
        deviceInfo.tcpStatus || 0,
        deviceInfo.batch_id || null,
        deviceInfo.createdAt || null,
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

  // 更新设备信息
  updateDevice: (deviceInfo) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `UPDATE devices SET name = ?, ip = ?, port = ?, device_code = ?, batch_id = ? WHERE id = ?`;
      db.run(sql, [
        deviceInfo.name || null,
        deviceInfo.ip,
        deviceInfo.port,
        deviceInfo.device_code || null,
        deviceInfo.batch_id || null,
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

  // 更新设备状态
  updateDeviceStatus: (deviceId, tcpStatus) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `UPDATE devices SET tcpStatus = ?, last_test_time = CURRENT_TIMESTAMP WHERE id = ?`;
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

  // 更新测试结果
  updateTestResult: (deviceId, testResult) => {
    return new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      const sql = `UPDATE devices SET testResult = ?, last_test_time = CURRENT_TIMESTAMP WHERE id = ?`;
      db.run(sql, [testResult, deviceId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve(this.changes);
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