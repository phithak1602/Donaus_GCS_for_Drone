// ==========================================
// WiFi Manager — ตั้งค่าเครือข่ายของชุดควบคุมบนโดรน
// ==========================================
//
// หน้านี้ถูกออกแบบให้ใช้บนมือถือได้ เพราะตอนชุดควบคุมหาเครือข่ายไม่เจอ
// มันจะปล่อยฮอตสปอตออกมา แล้วผู้ใช้ต้องต่อด้วยมือถือเข้ามาตั้งค่าที่นี่
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Wifi, WifiOff, Radio, Lock, Trash2, ShieldAlert, CheckCircle } from 'lucide-react';
import * as api from '../../lib/api';

const MODE_INFO = {
  station: { label: 'ต่อเครือข่ายอยู่', color: 'var(--accent-green)', Icon: Wifi },
  hotspot: { label: 'กำลังปล่อยฮอตสปอต', color: 'var(--accent-yellow)', Icon: Radio },
  disconnected: { label: 'ไม่ได้ต่อเครือข่าย', color: 'var(--accent-red)', Icon: WifiOff },
  unavailable: { label: 'ใช้งานไม่ได้บนเครื่องนี้', color: 'var(--text-secondary)', Icon: ShieldAlert },
  unknown: { label: 'กำลังตรวจสอบ...', color: 'var(--text-secondary)', Icon: RefreshCw },
};

const signalBars = (pct) => (pct >= 75 ? '▂▄▆█' : pct >= 50 ? '▂▄▆' : pct >= 25 ? '▂▄' : '▂');

export function WifiManager() {
  const [status, setStatus] = useState(null);
  const [networks, setNetworks] = useState([]);
  const [saved, setSaved] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [busyMsg, setBusyMsg] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const pollRef = useRef(null);

  const selected = networks.find((n) => n.ssid === ssid);
  const isOpen = selected?.open === true;
  const unavailable = status?.mode === 'unavailable';

  const loadStatus = useCallback(async () => {
    try {
      const data = await api.getWifiStatus();
      if (data.status === 'success') {
        setStatus(data);
        if (data.mode === 'unavailable') setError(data.lastAction || '');
        else setError('');
      } else {
        setError(data.message || '');
        setStatus({ mode: 'unavailable' });
      }
    } catch (e) {
      // ตอนชุดควบคุมสลับโหมด การเชื่อมต่อจะขาดชั่วคราว ถือเป็นเรื่องปกติ
      setStatus((prev) => prev || { mode: 'unknown' });
    }
  }, []);

  const loadSaved = useCallback(async () => {
    try {
      const data = await api.getSavedWifi();
      if (data.status === 'success') setSaved(data.saved);
    } catch (e) {
      /* ไม่สำคัญพอที่จะแจ้งผู้ใช้ */
    }
  }, []);

  useEffect(() => {
    loadStatus();
    loadSaved();
    pollRef.current = setInterval(loadStatus, 4000);
    return () => clearInterval(pollRef.current);
  }, [loadStatus, loadSaved]);

  const scan = async () => {
    setScanning(true);
    setError('');
    try {
      const data = await api.scanWifi();
      if (data.status === 'success') {
        setNetworks(data.networks);
        if (data.networks.length === 0) setNotice('ไม่พบเครือข่ายใด ๆ ลองกดสแกนอีกครั้ง');
      } else setError(data.message);
    } catch (e) {
      setError('ติดต่อชุดควบคุมไม่ได้: ' + e.message);
    } finally {
      setScanning(false);
    }
  };

  const connect = async () => {
    if (!ssid) return;
    const inHotspot = status?.mode === 'hotspot';
    const warn = inHotspot
      ? `ตอนนี้คุณกำลังต่อผ่านฮอตสปอตของโดรนอยู่\n\nเมื่อชุดควบคุมย้ายไปเครือข่าย "${ssid}" ฮอตสปอตจะดับ และมือถือของคุณจะหลุดทันที\n\nถ้าต่อสำเร็จ: เข้าเว็บใหม่ที่ http://${status?.hostname || 'pi-drone'}.local:8000\nถ้าต่อไม่สำเร็จ: ชุดควบคุมจะเปิดฮอตสปอต "${status?.hotspotSsid || 'Drone_Setup'}" คืนให้เองภายในไม่กี่สิบวินาที\n\nดำเนินการต่อ?`
      : `เปลี่ยนเครือข่ายของโดรนไปเป็น "${ssid}" ใช่หรือไม่?\n\nIP จะเปลี่ยน หน้าเว็บนี้จะหลุด\nถ้าต่อไม่สำเร็จ ชุดควบคุมจะเปิดฮอตสปอตคืนให้อัตโนมัติ`;

    if (!window.confirm(warn)) return;

    setBusyMsg(`กำลังลองเชื่อมต่อ ${ssid}...`);
    setError('');
    setNotice('');
    try {
      const data = await api.connectWifi(ssid, isOpen ? '' : password);
      if (data.status === 'success') {
        setNotice(data.message);
        setPassword('');
      } else {
        setError(data.message);
        setBusyMsg('');
      }
    } catch (e) {
      setNotice('ชุดควบคุมกำลังสลับเครือข่าย การเชื่อมต่อจึงขาดชั่วคราว — รอสักครู่แล้วเข้าใหม่');
    }
  };

  // เลิกแสดง "กำลังเชื่อมต่อ" เมื่อสถานะฝั่งชุดควบคุมนิ่งแล้ว
  useEffect(() => {
    if (!busyMsg || !status) return;
    if (status.busy === false && (status.mode === 'station' || status.mode === 'hotspot')) {
      const t = setTimeout(() => setBusyMsg(''), 2000);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [status, busyMsg]);

  const startHotspot = async () => {
    if (!window.confirm('เปิดฮอตสปอตของโดรนตอนนี้?\n\nชุดควบคุมจะหลุดจากเครือข่ายปัจจุบัน')) return;
    setBusyMsg('กำลังเปิดฮอตสปอต...');
    try {
      const data = await api.startHotspot();
      if (data.status === 'success') setNotice(data.message);
      else setError(data.message);
    } catch (e) {
      setNotice('ชุดควบคุมกำลังสลับโหมด — รอสักครู่');
    } finally {
      setTimeout(() => setBusyMsg(''), 2000);
    }
  };

  const forgetNetwork = async (name) => {
    if (!window.confirm(`ลบเครือข่าย "${name}" ออกจากความจำของชุดควบคุม?`)) return;
    const data = await api.forgetWifi(name);
    if (data.status === 'success') {
      setNotice(data.message);
      loadSaved();
    } else setError(data.message);
  };

  const mode = MODE_INFO[status?.mode] || MODE_INFO.unknown;
  const ModeIcon = mode.Icon;

  return (
    <div style={{ width: '100%', maxWidth: '800px' }}>
      <h2 style={{ marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Wifi size={24} color="var(--accent-green)" /> ตั้งค่าเครือข่าย WiFi ของโดรน
      </h2>
      <p style={{ color: 'var(--text-secondary)', marginBottom: '18px', fontSize: '0.88rem' }}>
        เปลี่ยนเครือข่ายที่ <b>ชุดควบคุมบนโดรน (Raspberry Pi)</b> เชื่อมต่ออยู่ — ไม่ใช่เครือข่ายของเครื่องที่เปิดหน้านี้
      </p>

      {/* สถานะปัจจุบัน */}
      <div
        className="donaus-panel"
        // เน้นสีด้วยวงขอบด้านในที่โค้งตามกล่อง แทนแถบหนาด้านซ้ายที่ปลายเป็นมุมตัด
        style={{
          padding: '16px', marginBottom: '14px',
          boxShadow: `inset 0 0 0 1px ${mode.color}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <ModeIcon size={30} color={mode.color} className={status?.mode === 'unknown' ? 'spin' : ''} />
          <div style={{ flex: 1, minWidth: '180px' }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              สถานะของชุดควบคุม
            </div>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, color: mode.color }}>{mode.label}</div>
            {status?.ssid && (
              <div style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>{status.ssid}</div>
            )}
            {status?.ip && (
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                IP {status.ip} {status.iface ? `· ${status.iface}` : ''}
              </div>
            )}
          </div>
          <button className="donaus-btn" style={{ padding: '8px 12px' }} onClick={loadStatus} title="อ่านสถานะใหม่">
            <RefreshCw size={16} />
          </button>
        </div>

        {status?.lastAction && !unavailable && (
          <div style={{ marginTop: '10px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            ล่าสุด: {status.lastAction}
          </div>
        )}

        {status?.mode === 'station' && (
          <div style={{ marginTop: '10px', fontSize: '0.8rem', color: 'var(--accent-green)' }}>
            เข้าเว็บได้ที่ <b>http://{status.hostname || 'pi-drone'}.local:8000</b>
          </div>
        )}
        {status?.mode === 'hotspot' && (
          <div style={{ marginTop: '10px', fontSize: '0.8rem', color: 'var(--accent-yellow)' }}>
            ฮอตสปอต <b>{status.hotspotSsid}</b> กำลังทำงาน — เลือกเครือข่ายด้านล่างเพื่อให้ชุดควบคุมกลับไปต่ออินเทอร์เน็ต
          </div>
        )}
      </div>

      {unavailable && (
        <div className="alert-box warn" style={{ display: 'block', padding: '14px', fontSize: '0.82rem' }}>
          <div style={{ fontWeight: 700, marginBottom: '6px' }}>
            ใช้งานไม่ได้บนเครื่องนี้
          </div>
          WiFi Manager ทำงานผ่าน NetworkManager (`nmcli`) ซึ่งมีเฉพาะบน Linux
          <br />
          ให้รัน backend บน Raspberry Pi แล้วติดตั้งด้วย
          <br />
          <code style={{ color: 'var(--accent-green)' }}>
            sudo bash backend/setup/install_wifi_manager.sh
          </code>
        </div>
      )}

      {busyMsg && (
        <div className="alert-box info" style={{ alignItems: 'center', fontSize: '0.82rem' }}>
          <RefreshCw size={16} className="spin" /> {busyMsg}
        </div>
      )}
      {notice && (
        <div className="alert-box ok" style={{ alignItems: 'center', fontSize: '0.82rem' }}>
          <CheckCircle size={14} style={{ display: 'inline', marginRight: 6 }} />
          {notice}
        </div>
      )}
      {error && (
        <div className="alert-box danger" style={{ fontSize: '0.82rem' }}>
          {error}
        </div>
      )}

      {/* เลือกเครือข่าย */}
      <div className="donaus-panel" style={{ padding: '18px', marginBottom: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h4 style={{ margin: 0 }}>เครือข่ายที่พบ</h4>
          <button className="donaus-btn secondary" onClick={scan} disabled={scanning || unavailable}>
            <RefreshCw size={16} className={scanning ? 'spin' : ''} /> {scanning ? 'กำลังค้นหา...' : 'สแกน'}
          </button>
        </div>

        {networks.length > 0 && (
          <div
            className="hide-scrollbar"
            style={{ maxHeight: '260px', overflowY: 'auto', marginBottom: '14px', display: 'flex', flexDirection: 'column', gap: '6px' }}
          >
            {networks.map((net) => {
              const active = net.ssid === ssid;
              return (
                <button
                  key={net.ssid}
                  onClick={() => {
                    setSsid(net.ssid);
                    setPassword('');
                  }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                    padding: '11px 12px', borderRadius: 'var(--rad-sm)', cursor: 'pointer', textAlign: 'left',
                    background: active ? 'var(--accent-green-soft)' : 'var(--panel-bg-soft)',
                    border: `1px solid ${active ? 'var(--accent-green)' : 'transparent'}`,
                    color: 'var(--text-primary)', fontSize: '0.9rem',
                  }}
                >
                  <span style={{ fontFamily: 'monospace', color: 'var(--accent-green)', minWidth: '34px' }}>
                    {signalBars(net.signal)}
                  </span>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {net.ssid}
                    {net.inUse && <span style={{ color: 'var(--accent-green)', marginLeft: 6 }}>● ใช้อยู่</span>}
                    {net.saved && !net.inUse && (
                      <span style={{ color: 'var(--text-secondary)', marginLeft: 6, fontSize: '0.75rem' }}>จำไว้แล้ว</span>
                    )}
                  </span>
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>{net.signal}%</span>
                  {!net.open && <Lock size={13} color="var(--text-secondary)" />}
                </button>
              );
            })}
          </div>
        )}

        <div className="form-group" style={{ marginBottom: '12px' }}>
          <span className="form-label">ชื่อเครือข่าย (SSID)</span>
          <input
            type="text"
            className="donaus-input"
            style={{ width: '100%', padding: '12px' }}
            value={ssid}
            onChange={(e) => setSsid(e.target.value)}
            placeholder="เลือกจากรายการ หรือพิมพ์เองถ้าเป็นเครือข่ายซ่อน"
            disabled={unavailable}
          />
        </div>

        <div className="form-group" style={{ marginBottom: '18px' }}>
          <span className="form-label">รหัสผ่าน</span>
          <input
            type="password"
            className="donaus-input"
            style={{ width: '100%', padding: '12px' }}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isOpen ? 'เครือข่ายนี้ไม่มีรหัสผ่าน' : 'ใส่รหัสผ่าน WiFi'}
            disabled={isOpen || unavailable}
          />
        </div>

        <button
          className="donaus-btn primary"
          style={{ width: '100%', padding: '14px', fontSize: '1.05rem' }}
          onClick={connect}
          disabled={!ssid || unavailable || !!busyMsg}
        >
          ให้ชุดควบคุมเชื่อมต่อเครือข่ายนี้
        </button>

        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '10px', lineHeight: 1.6 }}>
          ถ้าเชื่อมต่อไม่สำเร็จ ชุดควบคุมจะเปิดฮอตสปอต <b>{status?.hotspotSsid || 'Drone_Setup'}</b> คืนให้อัตโนมัติ
          จึงไม่มีทางเข้าถึงไม่ได้
        </div>
      </div>

      {/* เครือข่ายที่จำไว้ */}
      {saved.length > 0 && (
        <div className="donaus-panel" style={{ padding: '18px', marginBottom: '14px' }}>
          <h4 style={{ margin: '0 0 12px' }}>เครือข่ายที่ชุดควบคุมจำไว้</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {saved.map((s) => (
              <div
                key={s.ssid}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  background: 'var(--panel-bg-soft)', padding: '10px 12px', borderRadius: 'var(--rad-sm)',
                }}
              >
                <span style={{ fontSize: '0.9rem' }}>{s.ssid}</span>
                <button
                  className="donaus-btn danger"
                  style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                  onClick={() => forgetNetwork(s.ssid)}
                >
                  <Trash2 size={13} /> ลืม
                </button>
              </div>
            ))}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '10px' }}>
            ชุดควบคุมจะต่อเครือข่ายที่จำไว้ให้เองอัตโนมัติเมื่อเจอสัญญาณ
          </div>
        </div>
      )}

      {/* เปิดฮอตสปอตเอง */}
      <div className="donaus-panel" style={{ padding: '18px' }}>
        <h4 style={{ margin: '0 0 8px' }}>ฮอตสปอตสำรอง</h4>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.7, marginBottom: '14px' }}>
          เมื่อชุดควบคุมหาเครือข่ายไม่เจอเกิน 30 วินาที จะเปิดฮอตสปอต{' '}
          <b>{status?.hotspotSsid || 'Drone_Setup'}</b> ให้เองอัตโนมัติ
          <br />
          ต่อฮอตสปอตแล้วเข้าเว็บที่ <b>http://{status?.hostname || 'pi-drone'}.local:8000</b> หรือ{' '}
          <b>http://10.42.0.1:8000</b>
        </p>
        <button
          className="donaus-btn outline"
          style={{ width: '100%', padding: '12px' }}
          onClick={startHotspot}
          disabled={unavailable || status?.mode === 'hotspot' || !!busyMsg}
        >
          <Radio size={16} /> {status?.mode === 'hotspot' ? 'ฮอตสปอตกำลังทำงาน' : 'เปิดฮอตสปอตเดี๋ยวนี้'}
        </button>
      </div>
    </div>
  );
}

export default WifiManager;
