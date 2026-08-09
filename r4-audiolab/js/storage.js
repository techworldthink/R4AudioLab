/**
 * R4 AudioLab Storage Module
 * Manages local calibration data, amplifier test history, and saved reports using LocalStorage
 */

const STORAGE_KEYS = {
  CALIBRATION: 'r4_audiolab_calibration',
  TEST_HISTORY: 'r4_audiolab_test_history',
  SETTINGS: 'r4_audiolab_settings'
};

export class StorageManager {
  // --- Calibration Data ---
  static getCalibration() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CALIBRATION);
      return data ? JSON.parse(data) : { isCalibrated: false, refVoltage: 1.0, refDbFS: -12.0, voltsPerFs: null };
    } catch (e) {
      console.error('Failed to load calibration data:', e);
      return { isCalibrated: false, refVoltage: 1.0, refDbFS: -12.0, voltsPerFs: null };
    }
  }

  static saveCalibration(calibrationData) {
    try {
      localStorage.setItem(STORAGE_KEYS.CALIBRATION, JSON.stringify(calibrationData));
      return true;
    } catch (e) {
      console.error('Failed to save calibration data:', e);
      return false;
    }
  }

  static clearCalibration() {
    localStorage.removeItem(STORAGE_KEYS.CALIBRATION);
  }

  // --- Test History ---
  static getTestHistory() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.TEST_HISTORY);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.error('Failed to load test history:', e);
      return [];
    }
  }

  static saveTestResult(testResult) {
    try {
      const history = this.getTestHistory();
      const newEntry = {
        id: 'test_' + Date.now(),
        timestamp: new Date().toISOString(),
        ...testResult
      };
      history.unshift(newEntry); // Add to beginning
      localStorage.setItem(STORAGE_KEYS.TEST_HISTORY, JSON.stringify(history));
      return newEntry;
    } catch (e) {
      console.error('Failed to save test result:', e);
      return null;
    }
  }

  static getTestById(id) {
    const history = this.getTestHistory();
    return history.find(item => item.id === id) || null;
  }

  static deleteTestResult(id) {
    try {
      let history = this.getTestHistory();
      history = history.filter(item => item.id !== id);
      localStorage.setItem(STORAGE_KEYS.TEST_HISTORY, JSON.stringify(history));
      return true;
    } catch (e) {
      console.error('Failed to delete test result:', e);
      return false;
    }
  }
}
