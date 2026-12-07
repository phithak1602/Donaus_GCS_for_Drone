// ==========================================
// แท็บดีบัก: ข้อความ MAVLink ดิบที่บอร์ด Pixhawk ส่งมา
// ==========================================
//
// ต่างจากแท็บ "ข้อความระบบ (Messages)" อย่างไร
// -----------------------------------------
// แท็บนั้นแสดง "ข้อความที่แปลให้คนอ่าน" — STATUSTEXT ของบอร์ด บวกข้อความที่
// ระบบเราสร้างเองเป็นภาษาไทย เช่น "อัปโหลดภารกิจสำเร็จ!"  ดีสำหรับใช้งานจริง
// แต่ตอบไม่ได้ว่าบอร์ดกำลังทำอะไรอยู่ เพราะของที่ไม่ได้แปลจะไม่โชว์เลย
//
// แท็บนี้ตรงกันข้าม: ทุกแพ็กเก็ตที่เข้ามา ชื่อชนิดและชื่อฟิลด์ตามสเปก MAVLink
// ตรง ๆ ไม่แปลไม่ตีความ เพราะชื่อพวกนี้คือคำที่ใช้ค้นในเอกสาร ArduPilot
// และคือคำที่ตรงกับที่เห็นใน Mission Planner -> Ctrl+F -> MAVLink Inspector
// ถ้าแปลเป็นไทยจะเอาไปเทียบกับอะไรไม่ได้เลย ซึ่งทำให้แท็บนี้ไร้ประโยชน์
//
// เนื้อหาในบรรทัดล็อกจึงเป็นภาษาอังกฤษล้วนโดยเจตนา — ส่วนป้ายปุ่มและคำอธิบาย
// รอบ ๆ ยังเป็นไทย เพราะนั่นคือส่วนที่ผู้ใช้ต้องตัดสินใจว่าจะกดอะไร
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine, Copy, Download, Eye, EyeOff, Pause, Play, Terminal, Trash2,
} from 'lucide-react';
import * as api from '../../lib/api';

/** ถี่แค่ไหนถึงจะไปขอของใหม่ (มิลลิวินาที) */
const POLL_MS = 500;

/** เก็บไว้ในหน้าเว็บกี่บรรทัด — มากกว่านี้เบราว์เซอร์เริ่มหน่วงตอนเลื่อน */
const KEEP_LINES = 1500;

/**
 * ชนิดที่มาถี่จนกลืนของอื่น — ปิดได้ด้วยปุ่มเดียว
 *
 * พวกนี้คือ stream ตำแหน่ง/ทัศนคติที่มาหลาย Hz ตลอดเวลา ถ้าไม่ปิด วงแหวน
 * 600 ช่องบนเซิร์ฟเวอร์จะเต็มด้วยมันในไม่ถึงครึ่งนาที แล้วแพ็กเก็ตที่เรา
 * อยากดูจริง ๆ (MISSION_* · COMMAND_ACK · STATUSTEXT) จะถูกดันหายไปก่อน
 */
const NOISY_TYPES = [
  'ATTITUDE', 'GLOBAL_POSITION_INT', 'VFR_HUD', 'GPS_RAW_INT', 'SYS_STATUS',
  'SERVO_OUTPUT_RAW', 'RC_CHANNELS', 'SCALED_IMU2', 'RAW_IMU', 'SCALED_PRESSURE',
  'LOCAL_POSITION_NED', 'BATTERY_STATUS', 'AHRS', 'AHRS2', 'EKF_STATUS_REPORT',
  'VIBRATION', 'SIMSTATE', 'SYSTEM_TIME', 'TIMESYNC', 'POWER_STATUS',
  'MEMINFO', 'HWSTATUS', 'MOUNT_STATUS', 'TERRAIN_REPORT', 'ESC_TELEMETRY_1_TO_4',
];

/** เวลาแบบมีมิลลิวินาที — ใช้ไล่ลำดับแพ็กเก็ตที่มาติดกัน */
function stamp(t) {
  const d = new Date(t * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

/**
 * ค่าของฟิลด์ในรูปแบบที่อ่านแล้วเทียบกับเอกสารได้
 *
 * ทศนิยมยาวเกินจำเป็นทำให้บรรทัดล้นจนอ่านไม่ออก แต่ตัดทิ้งหมดก็เสียข้อมูล
 * ที่ต้องใช้จริง — พิกัดใน MAVLink เป็นจำนวนเต็ม degE7 อยู่แล้ว (ไม่โดนปัด)
 * ส่วน float อย่าง roll/pitch/voltage ดู 4 ตำแหน่งก็เกินพอ
 */
function fmtValue(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v);
    return String(Number(v.toFixed(4)));
  }
  if (Array.isArray(v)) {
    // อาร์เรย์ยาว ๆ (เช่น ช่อง RC 18 ช่อง) ตัดให้เหลือพอเดาได้ว่าเป็นอะไร
    const head = v.slice(0, 8).map(fmtValue).join(',');
    return v.length > 8 ? `[${head},…+${v.length - 8}]` : `[${head}]`;
  }
  if (typeof v === 'string') return v.includes(' ') ? `"${v}"` : v;
  return String(v);
}

/** หนึ่งบรรทัดในล็อก — อังกฤษล้วน ตรงตามชื่อฟิลด์ของสเปก */
function fmtLine(m) {
  const body = Object.entries(m.fields)
    .map(([k, v]) => `${k}=${fmtValue(v)}`)
    .join(' ');
  return `${stamp(m.t)}  ${m.type.padEnd(24)} ${m.sys}.${m.comp}  ${body}`;
}

/**
 * สีของบรรทัดตามความสำคัญ
 *
 * ไม่ได้ไล่สีทุกชนิด เอาแค่กลุ่มที่ใช้ไล่ปัญหาจริง: ภารกิจ · ACK · ข้อความ
 * ที่บอร์ดบ่น  ที่เหลือสีกลางหมด ไม่งั้นกลายเป็นจอรุ้งที่แยกอะไรไม่ออก
 */
function lineColor(type) {
  if (type === 'STATUSTEXT') return 'var(--accent-yellow)';
  if (type === 'COMMAND_ACK' || type === 'MISSION_ACK') return 'var(--accent-primary)';
  if (type.startsWith('MISSION')) return 'var(--accent-blue)';
  if (type === 'HEARTBEAT') return 'var(--text-secondary)';
  if (type === 'RADIO_STATUS' || type === 'RADIO') return '#c084fc';
  return '#c8cfd9';
}

export function RawMavlink({ pixhawkConnected }) {
  const [lines, setLines] = useState([]);
  const [paused, setPaused] = useState(false);
  const [follow, setFollow] = useState(true);
  const [filter, setFilter] = useState('');
  const [rates, setRates] = useState([]);
  const [muted, setMuted] = useState([]);
  const [dropped, setDropped] = useState(0);
  const [bufferSize, setBufferSize] = useState(0);
  const [error, setError] = useState(null);
  const [showRates, setShowRates] = useState(true);
  /*
    ความสามารถที่บอร์ดประกาศมา

    อยู่ในแท็บนี้เพราะมันคือข้อมูลดีบักแบบเดียวกัน และเป็นตัวตอบว่าภารกิจ
    ถูกส่งด้วย MISSION_ITEM_INT (แม่น 1.1 ซม.) หรือ MISSION_ITEM ตัวเก่า
    (พิกัดเป็น float32 คลาดเคลื่อนได้ราว 1 เมตร) — ถ้าวันไหนพิกัดในโดรนเพี้ยน
    ไปเป็นเมตร นี่คือที่แรกที่ต้องมาดู
  */
  const [caps, setCaps] = useState(null);

  // id ล่าสุดที่ได้มาแล้ว — อยู่ใน ref เพราะตัวจับเวลาต้องอ่านค่าล่าสุดทุกรอบ
  const sinceRef = useRef(0);
  const boxRef = useRef(null);

  /*
    ตัวกรองทำงานฝั่งหน้าเว็บ ไม่ส่งไปกรองที่เซิร์ฟเวอร์

    เพราะถ้าส่ง types ไปกรอง เซิร์ฟเวอร์จะคืนแต่ชนิดนั้น แล้วบรรทัดที่เคยเก็บ
    ไว้ของชนิดอื่นจะหายไปจากจอทันทีที่พิมพ์ตัวกรอง — ซึ่งตรงข้ามกับที่ต้องการ
    เวลาไล่ปัญหา (อยากพิมพ์กรองดู แล้วลบตัวกรองเพื่อกลับไปเห็นบริบททั้งหมด)
  */
  const needle = filter.trim().toUpperCase();
  const shown = useMemo(() => {
    if (!needle) return lines;
    return lines.filter((l) => l.type.includes(needle) || l.text.toUpperCase().includes(needle));
  }, [lines, needle]);

  const poll = useCallback(async () => {
    try {
      const data = await api.getMavlinkRaw(sinceRef.current, [], 300);
      if (data.status !== 'success') return;
      setError(null);
      setRates(data.rates || []);
      setMuted(data.muted || []);
      setDropped(data.dropped || 0);
      setBufferSize(data.bufferSize || 0);
      sinceRef.current = data.next ?? sinceRef.current;

      const fresh = (data.messages || []).map((m) => ({
        id: m.id,
        type: m.type,
        text: fmtLine(m),
      }));
      if (fresh.length) {
        setLines((prev) => {
          const merged = prev.concat(fresh);
          return merged.length > KEEP_LINES ? merged.slice(merged.length - KEEP_LINES) : merged;
        });
      }
    } catch (e) {
      setError(String(e.message || e));
    }
  }, []);

  useEffect(() => {
    if (paused) return undefined;
    poll();
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [paused, poll]);

  /*
    ความสามารถของบอร์ดเปลี่ยนได้แค่ตอนเชื่อมต่อใหม่ จึงไม่ต้องดึงถี่เท่าล็อก
    ดึงรอบเดียวตอนเปิดแท็บ และดึงใหม่เมื่อสถานะการเชื่อมต่อเปลี่ยน
  */
  useEffect(() => {
    let alive = true;
    api.getPixhawkStatus()
      .then((d) => { if (alive) setCaps(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, [pixhawkConnected]);

  /*
    เลื่อนตามของใหม่

    ต้องเลื่อนหลังเบราว์เซอร์วาดเสร็จแล้ว ไม่ใช่ตอน state เปลี่ยน ไม่งั้น
    scrollHeight ยังเป็นค่าก่อนเพิ่มบรรทัด แล้วจะค้างอยู่สูงกว่าท้ายจริง
  */
  useEffect(() => {
    if (!follow || !boxRef.current) return;
    const el = boxRef.current;
    el.scrollTop = el.scrollHeight;
  }, [shown.length, follow]);

  const clearAll = async () => {
    await api.controlMavlinkRaw({ clear: true });
    sinceRef.current = 0;
    setLines([]);
    setDropped(0);
    setRates([]);
  };

  const toggleMute = async (type) => {
    const next = muted.includes(type) ? muted.filter((t) => t !== type) : muted.concat(type);
    const data = await api.controlMavlinkRaw({ mute: next });
    setMuted(data.muted || next);
  };

  const muteNoisy = async () => {
    // ปิดเฉพาะชนิดที่เห็นว่ามาจริงแล้ว — ไม่ต้องยัดรายชื่อทั้งก้อนให้เซิร์ฟเวอร์
    const seen = new Set(rates.map((r) => r.type));
    const next = Array.from(new Set(muted.concat(NOISY_TYPES.filter((t) => seen.has(t)))));
    const data = await api.controlMavlinkRaw({ mute: next });
    setMuted(data.muted || next);
  };

  const unmuteAll = async () => {
    const data = await api.controlMavlinkRaw({ mute: [] });
    setMuted(data.muted || []);
  };

  const asText = () => shown.map((l) => l.text).join('\n');

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(asText());
    } catch {
      // คลิปบอร์ดใช้ไม่ได้ถ้าเปิดผ่าน http แบบไม่ใช่ localhost (secure context)
      // เลยต้องมีทางลงให้เสมอ ไม่ปล่อยให้กดแล้วเงียบ
      window.prompt('คัดลอกด้วย Ctrl+C', asText().slice(0, 2000));
    }
  };

  const saveFile = () => {
    const blob = new Blob([asText()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.download = `mavlink-raw-${ts}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ width: '100%', maxWidth: '1100px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <h2 className="settings-h2">
        <Terminal size={22} color="var(--accent-primary)" /> ข้อมูลดิบจากบอร์ด (Raw MAVLink)
      </h2>

      <div className="alert-box info" style={{ marginBottom: 'var(--sp-3)', display: 'block' }}>
        ทุกแพ็กเก็ตที่บอร์ดส่งมา แสดงด้วยชื่อชนิดและชื่อฟิลด์ตามสเปก MAVLink
        {' '}<b>ไม่แปลเป็นไทย</b> เพื่อให้เอาไปค้นในเอกสาร ArduPilot และเทียบกับ
        {' '}MAVLink Inspector ของ Mission Planner ได้ตรงตัว
        <br />
        ถ้าต้องการข้อความแบบอ่านเข้าใจง่าย ให้ดูแท็บ &ldquo;ข้อความระบบ (Messages)&rdquo;
      </div>

      {!pixhawkConnected && (
        <div className="alert-box warn" style={{ marginBottom: 'var(--sp-3)' }}>
          ยังไม่ได้เชื่อมต่อบอร์ด — จะยังเห็นของที่ค้างอยู่ในบัฟเฟอร์ แต่จะไม่มีของใหม่เข้ามา
        </div>
      )}

      {/* ---- แถบควบคุม ---- */}
      <div className="raw-toolbar">
        <button
          className={`donaus-btn ${paused ? 'success' : 'warn'}`}
          onClick={() => setPaused((p) => !p)}
          title={paused ? 'ดึงของใหม่ต่อ' : 'หยุดดึงของใหม่ (ของที่เห็นอยู่ไม่หาย)'}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
          {paused ? ' เล่นต่อ' : ' พัก'}
        </button>

        <button
          className={`donaus-btn ${follow ? 'primary' : ''}`}
          onClick={() => setFollow((f) => !f)}
          title="เลื่อนจอตามบรรทัดใหม่อัตโนมัติ"
        >
          <ArrowDownToLine size={15} /> เลื่อนตาม
        </button>

        <input
          className="donaus-input"
          style={{ flex: '1 1 160px', minWidth: 0 }}
          placeholder="กรอง เช่น MISSION, ACK, STATUSTEXT"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />

        <button className="donaus-btn" onClick={copyAll} title="คัดลอกบรรทัดที่เห็นอยู่">
          <Copy size={15} />
        </button>
        <button className="donaus-btn" onClick={saveFile} title="บันทึกเป็นไฟล์ .txt">
          <Download size={15} />
        </button>
        <button className="donaus-btn danger-soft" onClick={clearAll} title="ล้างทั้งฝั่งเว็บและบัฟเฟอร์ของเซิร์ฟเวอร์">
          <Trash2 size={15} />
        </button>
      </div>

      <div className="field-hint" style={{ marginBottom: 'var(--sp-2)' }}>
        แสดง {shown.length.toLocaleString()} บรรทัด
        {needle && ` (กรองจาก ${lines.length.toLocaleString()})`}
        {' · '}บัฟเฟอร์เซิร์ฟเวอร์ {bufferSize} แพ็กเก็ต
        {dropped > 0 && (
          <span style={{ color: 'var(--accent-yellow)' }}>
            {' · '}ตกไป {dropped.toLocaleString()} แพ็กเก็ต (มาเร็วกว่าที่หน้าเว็บมาอ่าน — ปิดชนิดที่มาถี่ช่วยได้)
          </span>
        )}
        {error && <span style={{ color: 'var(--accent-red)' }}>{' · '}อ่านไม่ได้: {error}</span>}
      </div>

      {/* ---- ความสามารถของบอร์ด ---- */}
      {caps && (
        <div className="field-hint" style={{ marginBottom: 'var(--sp-2)', fontFamily: "'Cascadia Mono', Consolas, monospace" }}>
          AUTOPILOT_VERSION.capabilities ={' '}
          {caps.capabilities === null || caps.capabilities === undefined
            ? 'ยังไม่ได้รับจากบอร์ด'
            : `${caps.capabilities} (0x${Number(caps.capabilities).toString(16)})`}
          {' · '}
          <span style={{ color: caps.missionInt ? 'var(--accent-primary)' : 'var(--accent-yellow)' }}>
            MISSION_INT = {caps.missionInt ? 'yes' : 'no'}
          </span>
          {' → '}ส่งภารกิจด้วย {caps.missionInt ? 'MISSION_ITEM_INT' : 'MISSION_ITEM'}
        </div>
      )}

      {/* ---- ล็อก ---- */}
      <div className="console-box raw-console" ref={boxRef}>
        {shown.length === 0 ? (
          <div style={{ textAlign: 'center', opacity: 0.6, marginTop: '20px' }}>
            ยังไม่มีแพ็กเก็ต — เชื่อมต่อบอร์ดแล้วรอสักครู่
            {muted.length > 0 && ' (หรือชนิดที่เข้ามาถูกปิดเก็บไว้ทั้งหมด)'}
          </div>
        ) : (
          shown.map((l) => (
            <div key={l.id} className="raw-line" style={{ color: lineColor(l.type) }}>
              {l.text}
            </div>
          ))
        )}
      </div>

      {/* ---- ตารางอัตราแต่ละชนิด ---- */}
      <div style={{ marginTop: 'var(--sp-3)' }}>
        <div className="raw-rates-head">
          <button className="donaus-btn" style={{ padding: '4px 10px' }} onClick={() => setShowRates((s) => !s)}>
            {showRates ? <EyeOff size={14} /> : <Eye size={14} />}
            {' '}ชนิดที่บอร์ดส่งมา ({rates.length})
          </button>
          {showRates && (
            <div style={{ display: 'flex', gap: 'var(--sp-2)', flexWrap: 'wrap' }}>
              <button className="donaus-btn" style={{ padding: '4px 10px' }} onClick={muteNoisy}>
                ปิดชนิดที่มาถี่
              </button>
              <button className="donaus-btn" style={{ padding: '4px 10px' }} onClick={unmuteAll} disabled={muted.length === 0}>
                เปิดทั้งหมด
              </button>
            </div>
          )}
        </div>

        {showRates && (
          <>
            <div className="field-hint" style={{ margin: 'var(--sp-2) 0' }}>
              กดชื่อชนิดเพื่อปิด/เปิดการเก็บลงล็อก — ชนิดที่ปิดยังถูกนับอัตราให้ดูอยู่
              {' '}จึงใช้เช็คได้ว่า stream ที่ขอไปมาจริงที่กี่ Hz
            </div>
            <div className="raw-rates">
              {rates.length === 0 ? (
                <span className="field-hint">ยังไม่มีข้อมูล</span>
              ) : (
                rates.map((r) => (
                  <button
                    key={r.type}
                    className={`raw-rate-chip ${r.muted ? 'muted' : ''}`}
                    onClick={() => toggleMute(r.type)}
                    title={r.muted ? 'ปิดเก็บอยู่ — กดเพื่อเปิด' : 'กดเพื่อปิดไม่ให้เก็บลงล็อก'}
                  >
                    <span className="t">{r.type}</span>
                    <span className="n">{r.hz.toFixed(1)} Hz</span>
                    <span className="c">{r.count.toLocaleString()}</span>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default RawMavlink;
