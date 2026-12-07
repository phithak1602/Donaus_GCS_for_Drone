// ==========================================
// หน้า "ตั้งค่าระบบ" — ข้อความระบบ / คำสั่งควบคุม / พารามิเตอร์ / WiFi
// ==========================================
import React, { useState } from 'react';
import { Activity, AlertTriangle, Navigation, Play, RefreshCw, Settings, Terminal, Wifi } from 'lucide-react';
import * as api from '../lib/api';
import WifiManager from '../components/settings/WifiManager';
import RawMavlink from '../components/settings/RawMavlink';
import { COPTER_PARAM_UNITS } from '../config';

const TABS = [
  { id: 'messages', label: 'ข้อความระบบ (Messages)', icon: Activity },
  // แท็บดีบัก: ของดิบทุกแพ็กเก็ต ไม่แปลเป็นไทย — ใช้ตอบว่าบอร์ดกำลังทำอะไรอยู่
  // วางไว้ติดกับแท็บข้อความระบบ เพราะสองอันนี้คือ "ดูสิ่งที่บอร์ดพูด" คู่กัน
  // อันบนแปลแล้วสำหรับใช้งาน อันนี้ของดิบสำหรับไล่ปัญหา
  { id: 'raw', label: 'ข้อมูลดิบจากบอร์ด (Raw MAVLink)', icon: Terminal },
  { id: 'actions', label: 'คำสั่งควบคุม (Actions)', icon: Play },
  { id: 'params', label: 'พารามิเตอร์การบิน (Flight Params)', icon: Navigation },
  { id: 'wifi', label: 'ตั้งค่า WiFi (WiFi Manager)', icon: Wifi },
];

export function SettingsPage({ systemMessages, pixhawkConnected }) {
  // มาจาก captive portal ของฮอตสปอต -> เปิดแท็บตั้งค่า WiFi ให้เลย
  const fromCaptivePortal =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('wifi') === 'setup';
  const [tab, setTab] = useState(fromCaptivePortal ? 'wifi' : 'messages');

  return (
    <div className="main-content page-scroll settings-page">
      <div className="settings-container">
        <div className="settings-sidebar">
          <div className="sidebar-title">Pixhawk / Copter Config</div>
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`settings-tab-btn ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
              <Icon size={16} /> <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="settings-content">
          {tab === 'messages' && <MessagesTab systemMessages={systemMessages} />}
          {tab === 'raw' && <RawMavlink pixhawkConnected={pixhawkConnected} />}
          {tab === 'actions' && <ActionsTab pixhawkConnected={pixhawkConnected} />}
          {tab === 'params' && <FlightParamsTab pixhawkConnected={pixhawkConnected} />}
          {tab === 'wifi' && <WifiManager />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function MessagesTab({ systemMessages }) {
  const severityColor = (s) => {
    if (s <= 3) return 'var(--accent-red)';
    if (s === 4) return 'var(--accent-yellow)';
    if (s === 5) return 'var(--accent-blue)';
    if (s === 6) return 'var(--accent-primary)';
    return 'var(--text-secondary)';
  };

  return (
    <div style={{ maxWidth: '860px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <h2 className="settings-h2">
        <Activity size={22} color="var(--accent-blue)" /> ข้อความระบบ (MAVLink Messages)
      </h2>
      <div className="console-box">
        {systemMessages.length === 0 ? (
          <div style={{ textAlign: 'center', opacity: 0.6, marginTop: '20px' }}>
            ยังไม่มีข้อความระบบ (รอเชื่อมต่อหรือรอเหตุการณ์ใหม่)...
          </div>
        ) : (
          systemMessages.map((msg) => (
            <div key={`msg-${msg.id}`} style={{ color: severityColor(msg.severity), marginBottom: '4px' }}>
              [{new Date(msg.timestamp * 1000).toLocaleTimeString([], { hour12: false })}] {msg.text}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
/**
 * โหมดบินของ ArduCopter ที่ใช้บ่อยจริงในงานภาคสนาม
 *
 * เรียงตามลำดับที่ใช้งานจริง: บินมือ -> อัตโนมัติ -> ฉุกเฉิน
 * โหมดที่เหลือ (ACRO, DRIFT, SPORT, FLIP, ...) ตั้งได้จากรีโมต ไม่ต้องมีปุ่มบนเว็บ
 * เพราะเป็นโหมดที่ต้องคุมด้วยมือตลอดเวลาอยู่แล้ว
 */
const MODE_GROUPS = [
  {
    title: 'บินด้วยมือ',
    modes: [
      { id: 'STABILIZE', hint: 'คุมเอียงเอง ไม่ล็อกความสูงและตำแหน่ง' },
      { id: 'ALT_HOLD', hint: 'ล็อกความสูง แต่ยังไหลตามลมในแนวราบ' },
      { id: 'LOITER', hint: 'ล็อกทั้งความสูงและตำแหน่ง — ปล่อยมือแล้วลอยนิ่ง' },
    ],
  },
  {
    title: 'อัตโนมัติ',
    modes: [
      { id: 'AUTO', hint: 'บินตามภารกิจที่อัปโหลดไว้' },
      { id: 'GUIDED', hint: 'รอรับคำสั่งจากสถานีภาคพื้น' },
    ],
  },
  {
    title: 'จบการบิน',
    modes: [
      { id: 'RTL', hint: 'ไต่ขึ้น RTL_ALT แล้วบินกลับ HOME และลงจอด' },
      { id: 'LAND', hint: 'ลงจอดตรงตำแหน่งปัจจุบัน' },
      { id: 'BRAKE', hint: 'หยุดนิ่งทันที ใช้เมื่อจะชนอะไรสักอย่าง' },
    ],
  },
];

const RELAYS = [
  { num: 1, label: 'ชัตเตอร์กล้อง' },
  { num: 2, label: 'ว่าง' },
  { num: 3, label: 'ไฟนำทาง' },
  { num: 4, label: 'ว่าง' },
];

function ActionsTab({ pixhawkConnected }) {
  const guard = (fn) => async () => {
    if (!pixhawkConnected) return alert('กรุณาเชื่อมต่อบอร์ดก่อน!');
    const data = await fn();
    if (data.status !== 'success') alert('คำสั่งล้มเหลว: ' + data.message);
  };

  /**
   * คำสั่งที่ทำให้ใบพัดหมุนหรือหยุดกลางอากาศ ต้องถามยืนยันก่อนเสมอ
   *
   * ของรถ กด ARM ผิดจังหวะแล้วรถแค่ขยับ  ของโดรน DISARM กลางอากาศคือ
   * ดับมอเตอร์ทั้งหมดแล้วปล่อยให้ตกลงพื้น ซึ่งกู้คืนไม่ได้เลย
   */
  const confirmGuard = (message, fn) => async () => {
    if (!pixhawkConnected) return alert('กรุณาเชื่อมต่อบอร์ดก่อน!');
    if (!window.confirm(message)) return;
    const data = await fn();
    if (data.status !== 'success') alert('คำสั่งล้มเหลว: ' + data.message);
  };

  return (
    <div style={{ width: '100%', maxWidth: '860px' }}>
      <h2 className="settings-h2">
        <Play size={22} color="var(--accent-yellow)" /> คำสั่งควบคุมโดรน (Flight Actions)
      </h2>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div className="settings-box">
          <h4>สถานะมอเตอร์ (Arming)</h4>
          <div className="alert-box warn" style={{ marginBottom: 14 }}>
            <AlertTriangle size={14} />
            <span>
              ARM = ใบพัดเริ่มหมุน ให้ทุกคนถอยห่างจากโดรนก่อนกด ·
              {' '}DISARM ขณะลอยอยู่ = มอเตอร์ดับทั้งหมดแล้วโดรนตกลงพื้น
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
            <button
              className="donaus-btn success"
              style={{ flex: 1, minWidth: '140px', padding: '12px' }}
              onClick={confirmGuard('ยืนยัน ARM?\n\nใบพัดจะเริ่มหมุนทันที — ตรวจสอบว่าไม่มีคนอยู่ใกล้โดรน', () => api.sendArm(true))}
            >
              ARM
            </button>
            <button
              className="donaus-btn danger"
              style={{ flex: 1, minWidth: '140px', padding: '12px' }}
              onClick={confirmGuard('ยืนยัน DISARM?\n\nถ้าโดรนยังลอยอยู่ มอเตอร์จะดับทั้งหมดและโดรนจะตกลงพื้น', () => api.sendArm(false))}
            >
              DISARM
            </button>
          </div>
        </div>

        <div className="settings-box">
          <h4>โหมดการบิน (Flight Mode)</h4>
          {MODE_GROUPS.map((group) => (
            <div key={group.title} style={{ marginBottom: 16 }}>
              <div className="field-hint" style={{ marginBottom: 6, fontWeight: 600 }}>{group.title}</div>
              <div className="mode-grid">
                {group.modes.map((m) => (
                  <button
                    key={m.id}
                    className="donaus-btn mode-btn"
                    onClick={m.id === 'LAND' || m.id === 'RTL'
                      ? confirmGuard(`ยืนยันสั่งโหมด ${m.id}?\n\n${m.hint}`, () => api.sendMode(m.id))
                      : guard(() => api.sendMode(m.id))}
                    title={m.hint}
                  >
                    <span className="mode-name">{m.id}</span>
                    <span className="mode-hint">{m.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="settings-box">
          <h4>สวิตช์ Relay (Relay Switch)</h4>
          {RELAYS.map((relay) => (
            <div key={relay.num} className="relay-row">
              <span>
                Relay {relay.num} <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>({relay.label})</span>
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="donaus-btn success" style={{ padding: '6px 12px' }} onClick={guard(() => api.sendRelay(relay.num - 1, 1))}>
                  High
                </button>
                <button className="donaus-btn danger-soft" style={{ padding: '6px 12px' }} onClick={guard(() => api.sendRelay(relay.num - 1, 0))}>
                  Low
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="settings-box">
          <h4>คำสั่งระบบ (System Commands)</h4>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
            <button
              className="donaus-btn"
              style={{ flex: 1, minWidth: '160px', padding: '12px' }}
              onClick={confirmGuard('เริ่มภารกิจใหม่ตั้งแต่จุดแรก?\n\nโดรนต้องอยู่ในโหมด AUTO และติดอาวุธแล้ว', () => api.sendSystem('restart_mission'))}
            >
              <Play size={16} /> เริ่มภารกิจใหม่
            </button>
            <button
              className="donaus-btn"
              style={{ flex: 1, minWidth: '160px', padding: '12px' }}
              onClick={confirmGuard('รีบูตบอร์ด Pixhawk?\n\nห้ามทำขณะโดรนลอยอยู่โดยเด็ดขาด', () => api.sendSystem('reboot'))}
            >
              <Settings size={16} /> Reboot Pixhawk
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
/**
 * พารามิเตอร์ ArduCopter ที่มีผลกับการบินภารกิจโดยตรง
 *
 * `unit` คือหน่วยที่บอร์ดเก็บจริง ซึ่งเกือบทั้งหมดเป็นเซนติเมตร
 * `human` คือหน่วยที่คนอ่านเข้าใจ ตารางนี้แสดงทั้งสองค่าคู่กันเสมอ เพราะการ
 * เขียนค่าลงบอร์ดต้องใช้หน่วยดิบ แต่การตัดสินใจว่าจะตั้งเท่าไรใช้หน่วยคน
 */
const FLIGHT_PARAM_LIST = [
  { name: 'WPNAV_SPEED', label: 'ความเร็วแนวราบในโหมด AUTO', human: 'ม./วิ', hint: 'ค่าปริยาย 1000 (10 ม./วิ) — งานถ่ายภาพมักลดเหลือ 300-500' },
  { name: 'WPNAV_SPEED_UP', label: 'ความเร็วไต่ขึ้น', human: 'ม./วิ', hint: 'ค่าปริยาย 250 (2.5 ม./วิ)' },
  { name: 'WPNAV_SPEED_DN', label: 'ความเร็วร่วงลง', human: 'ม./วิ', hint: 'ค่าปริยาย 150 (1.5 ม./วิ) — ลงเร็วเกินทำให้โดรนเข้าสภาวะวงแหวนอากาศ' },
  { name: 'WPNAV_ACCEL', label: 'อัตราเร่งแนวราบ', human: 'ม./วิ²', hint: 'ค่าปริยาย 250 — ต่ำลงทำให้ภาพนิ่งขึ้นตอนออกตัว' },
  { name: 'WPNAV_RADIUS', label: 'รัศมีถึงจุด', human: 'ม.', hint: 'ค่าปริยาย 200 (2 ม.) — จุดในภารกิจไม่ควรถี่กว่าค่านี้' },
  { name: 'RTL_ALT', label: 'ความสูงตอนบินกลับฐาน', human: 'ม.', hint: 'ค่าปริยาย 1500 (15 ม.) — ต้องสูงกว่าสิ่งกีดขวางทุกอย่างระหว่างทาง' },
  { name: 'RTL_ALT_FINAL', label: 'ความสูงสุดท้ายของ RTL', human: 'ม.', hint: '0 = ลงจอดเลย · มากกว่า 0 = ลอยรอที่ความสูงนั้น' },
  { name: 'LAND_SPEED', label: 'ความเร็วช่วงลงจอดสุดท้าย', human: 'ม./วิ', hint: 'ค่าปริยาย 50 (0.5 ม./วิ) — ช่วงนี้คือส่วนที่กินเวลามากที่สุด' },
  { name: 'ANGLE_MAX', label: 'มุมเอียงสูงสุด', human: '°', hint: 'ค่าปริยาย 3000 (30°) — สูงขึ้นบินสู้ลมได้ดีขึ้น แต่ภาพสั่นกว่า' },
  { name: 'FENCE_ALT_MAX', label: 'เพดานรั้วอิเล็กทรอนิกส์', human: 'ม.', hint: 'หน่วยเป็นเมตรอยู่แล้ว (ไม่ใช่ ซม.) · 0 = ไม่จำกัด' },
  { name: 'FENCE_RADIUS', label: 'รัศมีรั้วอิเล็กทรอนิกส์', human: 'ม.', hint: 'ระยะไกลสุดจาก HOME ที่ยอมให้บินออกไป' },
  { name: 'BATT_LOW_VOLT', label: 'แรงดันที่ถือว่าแบตต่ำ', human: 'V', hint: 'ถึงค่านี้บอร์ดจะทำตาม BATT_FS_LOW_ACT (มักตั้งเป็น RTL)' },
];

function FlightParamsTab({ pixhawkConnected }) {
  const [values, setValues] = useState({});
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState([]);
  const [readAt, setReadAt] = useState(null);

  const read = async () => {
    if (!pixhawkConnected) return alert('กรุณาเชื่อมต่อบอร์ดก่อน!');
    setBusy(true);
    try {
      const data = await api.getParams(FLIGHT_PARAM_LIST.map((p) => p.name));
      if (data.status === 'success') {
        setValues(data.values);
        setMissing(data.missing || []);
        setEdits({});
        setReadAt(new Date());
      } else alert(data.message);
    } finally {
      setBusy(false);
    }
  };

  const write = async () => {
    if (!pixhawkConnected) return alert('กรุณาเชื่อมต่อบอร์ดก่อน!');
    const payload = {};
    Object.entries(edits).forEach(([k, v]) => {
      if (v !== '' && !Number.isNaN(Number(v))) payload[k] = Number(v);
    });
    if (Object.keys(payload).length === 0) return alert('ยังไม่มีค่าที่แก้ไข');

    // แสดงทั้งค่าดิบและค่าที่แปลงแล้วตอนยืนยัน เพราะนี่คือจุดที่คนพลาดบ่อยที่สุด
    const lines = Object.entries(payload).map(([k, v]) => {
      const scale = COPTER_PARAM_UNITS[k] ?? 1;
      const info = FLIGHT_PARAM_LIST.find((p) => p.name === k);
      return scale !== 1 && info
        ? `${k} = ${v}  (= ${(v / scale).toFixed(2)} ${info.human})`
        : `${k} = ${v}`;
    });
    if (!window.confirm(`ยืนยันเขียนค่าลงบอร์ด?\n\n${lines.join('\n')}\n\nค่าที่กรอกเป็นหน่วยดิบของบอร์ด`)) return;

    setBusy(true);
    try {
      const data = await api.setParams(payload);
      if (data.status === 'success') {
        alert('เขียนค่าเรียบร้อย');
        await read();
      } else alert(data.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ width: '100%', maxWidth: '900px' }}>
      <h2 className="settings-h2">
        <Navigation size={22} color="var(--accent-primary)" /> พารามิเตอร์การบิน (Copter Navigation)
      </h2>
      <div className="alert-box info" style={{ marginBottom: 16, display: 'block' }}>
        <b>ระวังหน่วย:</b> ArduCopter เก็บค่าเหล่านี้เป็น<b>เซนติเมตร</b>เกือบทั้งหมด
        {' '}(ยกเว้น FENCE_* ที่เป็นเมตร) — ตั้ง WPNAV_RADIUS เป็น &quot;2&quot; โดยคิดว่าเป็นเมตร
        {' '}จะได้ 2 เซนติเมตร แล้วโดรนจะไปไม่ถึงจุดสักจุดและค้างลอยอยู่กลางอากาศ
        <br />ช่องกรอกด้านล่างใช้<b>หน่วยดิบของบอร์ด</b> ระบบจะแสดงค่าที่แปลงแล้วให้ดูคู่กัน
      </div>

      {readAt && (
        <div className="field-hint" style={{ marginBottom: 10 }}>
          อ่านล่าสุด {readAt.toLocaleTimeString('th-TH')}
          {missing.length > 0 && (
            <span style={{ color: 'var(--accent-yellow)' }}>
              {' '}· {missing.length} ตัวไม่มีในเฟิร์มแวร์รุ่นนี้ ({missing.join(', ')})
            </span>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: '12px', marginBottom: '20px' }}>
        <button className="donaus-btn" style={{ flex: 1, padding: '12px' }} onClick={read} disabled={busy}>
          <RefreshCw size={16} className={busy ? 'spin' : ''} />
          {busy ? ' กำลังอ่าน...' : ' อ่านค่าจากบอร์ด'}
        </button>
        <button className="donaus-btn primary" style={{ flex: 1, padding: '12px' }} onClick={write} disabled={busy}>
          เขียนค่าที่แก้ไขลงบอร์ด
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {FLIGHT_PARAM_LIST.map((p) => {
          const raw = values[p.name];
          const scale = COPTER_PARAM_UNITS[p.name] ?? 1;
          const isMissing = missing.includes(p.name);
          return (
            <div key={p.name} className="param-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  {p.name} <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>— {p.label}</span>
                </div>
                <div className="field-hint">{p.hint}</div>
              </div>
              <div className="param-value">
                {isMissing ? (
                  <span style={{ color: 'var(--text-secondary)' }}>ไม่มีในบอร์ด</span>
                ) : raw === undefined || raw === null ? (
                  <span style={{ color: 'var(--text-secondary)' }}>—</span>
                ) : (
                  <>
                    <span style={{ color: 'var(--accent-blue)', fontSize: '0.95rem' }}>{Number(raw).toFixed(2)}</span>
                    {scale !== 1 && (
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                        = {(Number(raw) / scale).toFixed(2)} {p.human}
                      </div>
                    )}
                  </>
                )}
              </div>
              <input
                type="number"
                step="any"
                className="donaus-input"
                style={{ width: '110px', flexShrink: 0 }}
                placeholder="ค่าใหม่"
                value={edits[p.name] ?? ''}
                onChange={(e) => setEdits({ ...edits, [p.name]: e.target.value })}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default SettingsPage;
