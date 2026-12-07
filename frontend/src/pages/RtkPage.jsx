// ==========================================
// หน้า "การเชื่อมต่อ RTK" — NTRIP / Base Station / Survey-In
// ==========================================
import React, { useEffect, useState } from 'react';
import { Activity, Radio, RefreshCw } from 'lucide-react';
import * as api from '../lib/api';

/**
 * คำวินิจฉัยระหว่างหา Survey-In
 *
 * u-blox ควรทำให้ meanAcc ลดลงเรื่อย ๆ จนต่ำกว่าเป้าหมาย
 * ถ้าค่าไม่ลดหรือเพิ่มขึ้น รอไปก็ไม่มีวันสำเร็จ ต้องบอกสาเหตุที่เป็นไปได้
 * ไม่ใช่ปล่อยให้ผู้ใช้นั่งดูตัวเลขสวิงไปมาโดยไม่รู้ว่าต้องทำอะไร
 */
function SurveyDiagnosis({ progress, target }) {
  const { trend, best, accuracy, duration, sats } = progress || {};
  if (!trend) {
    return (
      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '6px' }}>
        กำลังเก็บข้อมูลเพื่อประเมินแนวโน้ม (ราว 20 วินาที)
      </div>
    );
  }

  const good = trend === 'improving';
  const bad = trend === 'worsening';
  const color = good ? 'var(--accent-green)' : bad ? 'var(--accent-red)' : 'var(--accent-yellow)';
  const label = good ? 'ค่ากำลังดีขึ้น' : bad ? 'ค่ากำลังแย่ลง' : 'ค่านิ่ง ไม่ดีขึ้น';

  return (
    <div className="section-divider" style={{ marginTop: '8px', paddingTop: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
        <span style={{ color: 'var(--text-secondary)' }}>แนวโน้ม</span>
        <span style={{ color, fontWeight: 600 }}>{label}</span>
      </div>
      {best != null && (
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginTop: '2px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>ค่าดีที่สุดที่เคยได้</span>
          <span style={{ fontFamily: 'monospace' }}>{Number(best).toFixed(2)} ม.</span>
        </div>
      )}

      {!good && (
        <div
          className="alert-box warn"
          style={{ display: 'block', marginTop: '8px', fontSize: '0.72rem', lineHeight: 1.75 }}
        >
          <b>ค่าไม่ลดลง — รอต่อไปก็ไม่สำเร็จ</b>
          <br />
          สาเหตุที่พบบ่อย เรียงตามความน่าจะเป็น
          <br />
          1. เสาฐาน<b>ขยับ</b> — ต้องยึดแน่นสนิท ลมโยกเล็กน้อยก็ทำให้ค่าไม่ลู่เข้า
          <br />
          2. <b>เห็นฟ้าไม่พอ</b> — ต้องโล่งรอบตัว ห่างจากอาคาร ต้นไม้ กำแพง
          <br />
          3. <b>สัญญาณสะท้อน</b> จากหลังคาสังกะสี รถยนต์ ผนังกระจก
          {sats != null && sats < 200 && (
            <>
              <br />
              4. ข้อมูลที่เก็บได้ยังน้อย ({sats}) — ปกติควรเพิ่มขึ้นเร็ว ถ้าเพิ่มช้าแปลว่ารับดาวเทียมได้ไม่ดี
            </>
          )}
          <br />
          <span style={{ color: 'var(--text-secondary)' }}>
            ผ่านไปแล้ว {duration}s ที่ {Number(accuracy).toFixed(2)} ม. (เป้าหมาย {target} ม.)
            — ถ้าเกิน 5 นาทีแล้วยังไม่ลด ให้ย้ายจุดตั้งเสาแล้วเริ่มใหม่
          </span>
        </div>
      )}
    </div>
  );
}


/**
 * ปุ่มเชื่อมต่อประจำแต่ละวิธี
 *
 * เดิมมีปุ่ม "เชื่อมต่อ" ปุ่มเดียวอยู่บนสุด ใช้ร่วมกันทั้ง NTRIP และ Base Station
 * ผู้ใช้จึงกดผิดวิธีได้ง่ายมาก (กรอก NTRIP ไว้ แต่ระบบไปเปิด Base Station)
 * ตอนนี้แต่ละวิธีมีปุ่มของตัวเองอยู่ท้ายหัวข้อ พร้อมบอกชัดว่ากำลังจะเชื่อมแบบไหน
 */
function ConnectSection({ title, detail, connected, busy, onClick }) {
  return (
    <div className="section-divider" style={{ marginTop: '8px', paddingTop: '16px' }}>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: '10px', lineHeight: 1.6 }}>
        {detail}
      </div>
      <button
        className={`donaus-btn ${connected ? 'danger' : 'primary'}`}
        onClick={onClick}
        disabled={busy}
        style={{ width: '100%', padding: '14px', fontSize: '0.95rem', fontWeight: 600 }}
      >
        {busy ? 'กำลังดำเนินการ...' : connected ? 'ตัดการเชื่อมต่อ' : title}
      </button>
    </div>
  );
}


export function RtkPage({ telemetry, rtkStatus, setRtkStatus, surveyStatus, setSurveyStatus, surveyProgress, availablePorts, onRefreshPorts }) {
  const [rtkMode, setRtkMode] = useState('ntrip');
  const [busy, setBusy] = useState(false);
  // บัญชี NTRIP และพิกัดฐานเป็นข้อมูลของผู้ใช้แต่ละราย — ห้ามใส่ค่าจริงไว้ในซอร์ส
  // (ไฟล์นี้ build ลง frontend/dist ใครเปิดหน้าเว็บก็อ่านได้)
  const [ntrip, setNtrip] = useState({
    host: '',
    port: '2101',
    mountpoint: '',
    username: '',
    password: '',
  });
  const [baseCfg, setBaseCfg] = useState({ port: '', baudrate: '115200' });
  const [basePosMode, setBasePosMode] = useState('survey');
  const [surveyConfig, setSurveyConfig] = useState({ targetAccuracy: 2.0, targetDuration: 60 });
  const [fixedPos, setFixedPos] = useState({ lat: '', lng: '', alt: '' });

  // ยังไม่ได้เลือกพอร์ต Base → ใช้พอร์ตแรกที่หาเจอ ให้ตรงกับที่ช่องเลือกแสดงอยู่
  useEffect(() => {
    if (!baseCfg.port && availablePorts.length > 0) {
      setBaseCfg((c) => ({ ...c, port: availablePorts[0].device }));
    }
  }, [availablePorts, baseCfg.port]);
  const [rtkInfo, setRtkInfo] = useState(null);

  // ถามสถานะจริงจาก backend เป็นระยะ เพื่อให้เห็นสาเหตุที่เชื่อมไม่ได้
  // (เดิม /rtk/connect ตอบ success ทันทีเสมอ ผู้ใช้จึงไม่รู้ว่า NTRIP ปฏิเสธ 401)
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const d = await api.getRtkStatus();
        if (!stop && d.status === 'success') setRtkInfo(d);
      } catch (e) {
        /* backend ยังไม่ตอบ ไม่ต้องรบกวนผู้ใช้ */
      }
    };
    tick();
    const timer = setInterval(tick, 3000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  const toggleConnection = async () => {
    if (busy) return;

    if (rtkStatus === 'connected' || rtkStatus === 'connecting') {
      // การตัดการเชื่อมต่อต้องรอปิดพอร์ตและ join เธรดให้เรียบร้อย ใช้เวลาได้ถึง ~5 วินาที
      // จึงต้องล็อกปุ่มไว้ ไม่งั้นผู้ใช้กดรัวแล้วสั่งซ้อนกัน
      setBusy(true);
      try {
        await api.disconnectRtk();
        setRtkStatus('disconnected');
      } catch (e) {
        console.error('RTK Disconnect error', e);
        setRtkStatus('disconnected');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (rtkMode === 'ntrip' && (!ntrip.host.trim() || !ntrip.mountpoint.trim())) {
      alert('กรุณากรอก Host และ Mountpoint ของผู้ให้บริการ NTRIP');
      return;
    }
    if (rtkMode !== 'ntrip' && !baseCfg.port) {
      alert('กรุณาเลือกพอร์ตของ Base Station');
      return;
    }

    setBusy(true);
    setRtkStatus('connecting');
    try {
      const payload =
        rtkMode === 'ntrip'
          ? { mode: 'ntrip', ...ntrip, port: String(parseInt(ntrip.port, 10) || 2101) }
          : { mode: 'base', port: String(baseCfg.port), baudrate: parseInt(baseCfg.baudrate, 10) || 115200 };

      const data = await api.connectRtk(payload);
      if (data.status === 'success') {
        setRtkStatus('connected');
      } else {
        setRtkStatus('disconnected');
        alert('การเชื่อมต่อ RTK ล้มเหลว: ' + (data.message || JSON.stringify(data.detail || {})));
      }
    } catch (e) {
      setRtkStatus('disconnected');
      alert('ไม่สามารถเชื่อมต่อ Backend ได้: ' + e.message);
    } finally {
      setBusy(false);
    }
  };

  const startSurveyIn = async () => {
    try {
      const data = await api.startSurveyIn(surveyConfig);
      if (data.status === 'success') {
        alert('ส่งคำสั่ง Survey-In แล้ว กรุณารอเสา Base ตอบกลับ');
        setSurveyStatus('running');
      } else alert('ล้มเหลว: ' + data.message);
    } catch (e) {
      alert('ไม่สามารถติดต่อ Backend ได้');
    }
  };

  const cancelSurveyIn = async () => {
    const data = await api.cancelSurveyIn();
    if (data.status === 'success') setSurveyStatus('idle');
    else alert('Error: ' + data.message);
  };

  const forceUsePosition = async () => {
    const data = await api.setFixedEcef();
    if (data.status === 'success') {
      alert('บังคับใช้พิกัดปัจจุบัน (Fixed Mode) สำเร็จแล้ว!');
      setSurveyStatus('idle');
    } else alert('Error: ' + data.message);
  };

  const revertBase = async () => {
    await api.revertBase();
    setSurveyStatus('idle');
  };

  /** ตั้งพิกัดคงที่จากค่าที่ผู้ใช้กรอกเอง (เดิมปุ่มนี้ใช้พิกัด Survey ล่าสุดแทน) */
  const applyFixedPos = async () => {
    const lat = parseFloat(fixedPos.lat);
    const lng = parseFloat(fixedPos.lng);
    const alt = parseFloat(fixedPos.alt);
    if ([lat, lng, alt].some(Number.isNaN)) return alert('กรุณากรอกพิกัดให้ครบและถูกต้อง');

    const data = await api.setFixedLla({ lat, lng, alt, accuracy: 1.0 });
    if (data.status === 'success') {
      alert(`ตั้งพิกัดคงที่เรียบร้อย\n${lat}, ${lng}, ${alt} ม.`);
      setSurveyStatus('idle');
    } else alert('Error: ' + data.message);
  };

  return (
    <div className="main-content page-scroll">
      <div
        style={{
          background: 'var(--panel-bg)', border: '1px solid var(--panel-border)',
          borderRadius: 'var(--rad-lg)', width: '100%', maxWidth: '620px',
          margin: '0 auto', padding: 'var(--sp-5)', boxShadow: 'var(--shadow-md)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
          <Radio size={28} color="var(--accent-yellow)" />
          <h2 style={{ color: 'var(--text-primary)', margin: 0 }}>ตั้งค่าการเชื่อมต่อ RTK</h2>
        </div>

        <div
          style={{
            background: rtkStatus === 'connected' ? 'var(--accent-green-soft)' : 'var(--bg-sunken)',
            border: `1px solid ${rtkStatus === 'connected' ? 'var(--accent-green)' : 'var(--panel-border)'}`,
            padding: '16px', borderRadius: 'var(--rad-sm)', display: 'flex', justifyContent: 'space-between',
            alignItems: 'center', marginBottom: '24px',
          }}
        >
          <div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>สถานะการเชื่อมต่อ</div>
            <div style={{ fontSize: '1.2rem', fontWeight: 600, color: rtkStatus === 'connected' ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
              {rtkStatus === 'connected' ? 'เชื่อมต่อสำเร็จ' : rtkStatus === 'connecting' ? 'กำลังเชื่อมต่อ...' : 'ไม่ได้เชื่อมต่อ'}
            </div>
          </div>
          {/* ตอนเชื่อมต่ออยู่ ปุ่มตัดการเชื่อมต่อวางไว้ตรงนี้เพราะใช้ร่วมกันทั้งสองแบบ
              ส่วนปุ่ม "เชื่อมต่อ" ย้ายไปอยู่ท้ายแต่ละแบบ จะได้ไม่กดผิดข้าม */}
          {rtkStatus === 'connected' ? (
            <button
              className="donaus-btn danger"
              onClick={toggleConnection}
              disabled={busy}
              style={{ padding: '10px 20px', minWidth: '150px' }}
            >
              {busy ? 'กำลังดำเนินการ...' : 'ตัดการเชื่อมต่อ'}
            </button>
          ) : (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', textAlign: 'right', maxWidth: '190px' }}>
              เลือกวิธีเชื่อมต่อด้านล่าง แล้วกดปุ่มที่ท้ายหัวข้อนั้น
            </div>
          )}
        </div>

        {rtkInfo?.error && (
          <div className="alert-box danger" style={{ display: 'block', fontSize: '0.82rem' }}>
            <b>เชื่อมต่อไม่สำเร็จ:</b> {rtkInfo.error}
          </div>
        )}

        {rtkInfo?.warning && (
          <div className="alert-box warn" style={{ display: 'block', fontSize: '0.82rem' }}>
            {rtkInfo.warning}
          </div>
        )}

        {rtkStatus === 'connected' && rtkInfo?.rtcm && (
          <div style={{ background: 'var(--bg-sunken)', padding: '12px 16px', borderRadius: 'var(--rad-sm)', marginBottom: '12px', border: '1px solid var(--bg-sunken)' }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '6px' }}>
              การส่ง RTCM เข้าบอร์ด
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontFamily: 'monospace' }}>
              <span style={{ color: 'var(--accent-green)' }}>ส่งแล้ว {rtkInfo.rtcm.sent}</span>
              <span style={{ color: rtkInfo.rtcm.dropped > 0 ? 'var(--accent-yellow)' : 'var(--text-secondary)' }}>
                ทิ้ง {rtkInfo.rtcm.dropped} ({rtkInfo.rtcm.dropPercent}%)
              </span>
              {rtkInfo.rtcm.errors > 0 && <span style={{ color: 'var(--accent-red)' }}>ผิดพลาด {rtkInfo.rtcm.errors}</span>}
            </div>
          </div>
        )}

        {rtkStatus === 'connected' && (
          <div
            style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-sunken)',
              padding: '12px 16px', borderRadius: 'var(--rad-sm)', marginBottom: '24px', border: '1px solid var(--bg-sunken)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Activity size={18} color="var(--accent-blue)" />
              <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>ข้อมูลที่ส่งเข้าบอร์ด (Injected):</span>
            </div>
            <span style={{ fontFamily: 'monospace', color: 'var(--accent-blue)', fontWeight: 'bold', fontSize: '1.1rem' }}>
              {(telemetry?.rtk_injected_bytes || 0).toLocaleString()}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 'normal', color: 'var(--text-secondary)' }}>Bytes</span>
            </span>
          </div>
        )}

        {/* เลือกวิธีเชื่อมต่อ — เลือกได้อย่างเดียวเท่านั้น */}
        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
          เลือกวิธีรับค่าปรับแก้ (ใช้ได้ครั้งละหนึ่งวิธี)
        </div>
        <div className="tool-grid" style={{ marginBottom: '20px' }}>
          <button
            className={`donaus-btn ${rtkMode === 'ntrip' ? 'active' : ''}`}
            onClick={() => setRtkMode('ntrip')}
            disabled={rtkStatus === 'connected'}
            style={{ opacity: rtkStatus === 'connected' && rtkMode !== 'ntrip' ? 0.35 : 1 }}
          >
            ผ่านระบบกรมที่ดิน (NTRIP)
          </button>
          <button
            className={`donaus-btn ${rtkMode === 'base' ? 'active' : ''}`}
            onClick={() => setRtkMode('base')}
            disabled={rtkStatus === 'connected'}
            style={{ opacity: rtkStatus === 'connected' && rtkMode !== 'base' ? 0.35 : 1 }}
          >
            ผ่าน Base Station (Local)
          </button>
        </div>

        {rtkMode === 'ntrip' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
              กรอกข้อมูลบัญชี NTRIP จากกรมที่ดิน (CORS Network) เพื่อรับค่าปรับแก้ความแม่นยำระดับเซนติเมตร
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <TextField label="Host / IP Address" value={ntrip.host} onChange={(v) => setNtrip({ ...ntrip, host: v })} placeholder="เช่น caster.example.com" />
              <TextField label="Port" value={ntrip.port} onChange={(v) => setNtrip({ ...ntrip, port: v })} placeholder="เช่น 2101" />
            </div>
            <TextField label="Mountpoint" value={ntrip.mountpoint} onChange={(v) => setNtrip({ ...ntrip, mountpoint: v })} placeholder="ชื่อ mountpoint จากผู้ให้บริการ" />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <TextField label="Username" value={ntrip.username} onChange={(v) => setNtrip({ ...ntrip, username: v })} placeholder="ชื่อผู้ใช้งาน" />
              <TextField label="Password" type="password" value={ntrip.password} onChange={(v) => setNtrip({ ...ntrip, password: v })} placeholder="รหัสผ่าน" />
            </div>

            <ConnectSection
              title="เชื่อมต่อผ่านระบบกรมที่ดิน (NTRIP)"
              detail="ต้องมีอินเทอร์เน็ต และรับค่าปรับแก้จากเซิร์ฟเวอร์ CORS"
              connected={rtkStatus === 'connected'}
              busy={busy}
              onClick={toggleConnection}
            />
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
              ตั้งค่าการเชื่อมต่อเสาสัญญาณ Base Station (Local)
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
              <div className="form-group">
                <span className="form-label">COM Port</span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <select
                    className="donaus-input"
                    style={{ flex: 1, padding: '10px', background: 'var(--bg-sunken)' }}
                    value={baseCfg.port}
                    onChange={(e) => setBaseCfg({ ...baseCfg, port: e.target.value })}
                  >
                    {availablePorts.length > 0 ? (
                      availablePorts.map((p) => (
                        <option key={`rtk-${p.device}`} value={p.device}>
                          {p.device} ({p.description})
                        </option>
                      ))
                    ) : (
                      <option value="">ค้นหาพอร์ต...</option>
                    )}
                  </select>
                  <button className="donaus-btn" style={{ padding: '10px', background: 'var(--panel-border)' }} onClick={onRefreshPorts} title="ค้นหาพอร์ต">
                    <RefreshCw size={16} />
                  </button>
                </div>
              </div>
              <div className="form-group">
                <span className="form-label">Baud Rate</span>
                <select
                  className="donaus-input"
                  style={{ width: '100%', padding: '10px', background: 'var(--bg-sunken)' }}
                  value={baseCfg.baudrate}
                  onChange={(e) => setBaseCfg({ ...baseCfg, baudrate: e.target.value })}
                >
                  {['9600', '38400', '57600', '115200', '230400'].map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="section-divider">
              <h4 style={{ color: 'var(--text-primary)', marginBottom: '12px', fontSize: '0.95rem' }}>การกำหนดพิกัดเสา Base Station</h4>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                <button className={`donaus-btn ${basePosMode === 'survey' ? 'active' : ''}`} style={{ flex: 1, padding: '8px' }} onClick={() => setBasePosMode('survey')}>
                  Survey-In
                </button>
                <button className={`donaus-btn ${basePosMode === 'fixed' ? 'active' : ''}`} style={{ flex: 1, padding: '8px' }} onClick={() => setBasePosMode('fixed')}>
                  Fixed Position
                </button>
              </div>

              {basePosMode === 'survey' ? (
                <div style={{ background: 'var(--panel-bg-soft)', padding: '16px', borderRadius: 'var(--rad-sm)', border: '1px solid var(--panel-border)' }}>
                  <div style={{ marginBottom: '20px', background: 'var(--bg-sunken)', padding: '15px', borderRadius: 'var(--rad-sm)', boxShadow: 'inset 0 0 0 1px var(--accent-primary)' }}>
                    <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '5px' }}>📍 พิกัด Base Station ที่ใช้งานอยู่ปัจจุบัน</div>
                    {telemetry.base_station ? (
                      <div style={{ color: 'var(--text-primary)', fontSize: '0.95rem', display: 'flex', flexWrap: 'wrap', gap: '15px' }}>
                        <span><strong>Lat:</strong> {telemetry.base_station.lat}</span>
                        <span><strong>Lng:</strong> {telemetry.base_station.lng}</span>
                        <span><strong>Alt:</strong> {telemetry.base_station.alt}m</span>
                      </div>
                    ) : (
                      <div style={{ color: 'var(--accent-red)', fontSize: '0.95rem' }}>ยังไม่มีพิกัด / ปิดการทำงาน (โหมด Idle)</div>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                    <div>
                      <span className="form-label" style={{ fontSize: '0.75rem' }}>เป้าหมายความแม่นยำ (ม.)</span>
                      <input
                        type="number" className="donaus-input" step="0.1" disabled={surveyStatus !== 'idle'}
                        value={surveyConfig.targetAccuracy}
                        onChange={(e) => setSurveyConfig({ ...surveyConfig, targetAccuracy: parseFloat(e.target.value) })}
                      />
                    </div>
                    <div>
                      <span className="form-label" style={{ fontSize: '0.75rem' }}>เวลารอขั้นต่ำ (วินาที)</span>
                      <input
                        type="number" className="donaus-input" disabled={surveyStatus !== 'idle'}
                        value={surveyConfig.targetDuration}
                        onChange={(e) => setSurveyConfig({ ...surveyConfig, targetDuration: parseInt(e.target.value, 10) })}
                      />
                    </div>
                  </div>

                  {(surveyStatus !== 'idle' || telemetry.base_station) && (
                    <div style={{ marginBottom: '16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>สถานะการค้นหา:</span>
                        <span style={{ color: surveyStatus === 'valid' ? 'var(--accent-green)' : 'var(--accent-yellow)', fontWeight: 'bold' }}>
                          {surveyStatus === 'valid' ? '✓ ค้นหาเสร็จสิ้น' : surveyStatus === 'running' ? 'กำลังค้นหาพิกัด...' : 'ไม่ได้ค้นหา'}
                        </span>
                      </div>

                      {surveyStatus !== 'idle' && (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '0.85rem' }}>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              ข้อมูล (Obs): <span style={{ color: 'var(--accent-blue)', fontWeight: 'bold' }}>{surveyProgress.sats}</span>
                            </span>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              ความแม่นยำ:{' '}
                              <span style={{ color: surveyProgress.accuracy <= surveyConfig.targetAccuracy ? 'var(--accent-green)' : 'var(--accent-yellow)', fontWeight: 'bold' }}>
                                {surveyProgress.accuracy.toFixed(2)}m
                              </span>
                            </span>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              เวลา:{' '}
                              <span style={{ color: surveyProgress.duration >= surveyConfig.targetDuration ? 'var(--accent-green)' : 'var(--text-primary)', fontWeight: 'bold' }}>
                                {surveyProgress.duration}s
                              </span>
                            </span>
                          </div>

                          <div style={{ fontSize: '0.8rem', padding: '8px', background: 'var(--bg-sunken)', borderRadius: 'var(--rad-xs)', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <span style={{ color: 'var(--text-secondary)' }}>Lat: <span style={{ color: 'var(--text-primary)' }}>{surveyProgress.lat}</span></span>
                            <span style={{ color: 'var(--text-secondary)' }}>Lng: <span style={{ color: 'var(--text-primary)' }}>{surveyProgress.lng}</span></span>
                            <span style={{ color: 'var(--text-secondary)' }}>Alt: <span style={{ color: 'var(--text-primary)' }}>{surveyProgress.alt}m</span></span>
                          </div>

                          <div style={{ width: '100%', height: '6px', background: 'var(--panel-border)', borderRadius: 'var(--rad-pill)', overflow: 'hidden' }}>
                            <div
                              style={{
                                height: '100%',
                                borderRadius: 'var(--rad-pill)',
                                background: surveyStatus === 'valid' ? 'var(--accent-green)' : 'var(--accent-blue)',
                                width: `${Math.min(100, (surveyProgress.duration / surveyConfig.targetDuration) * 100)}%`,
                                transition: 'width 1s linear',
                              }}
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {surveyStatus === 'idle' ? (
                      <>
                        <button className="donaus-btn primary" style={{ flex: 1, padding: '10px', minWidth: '150px' }} onClick={startSurveyIn}>
                          เริ่ม Survey-In ใหม่
                        </button>
                        {telemetry.base_station && (
                          <button className="donaus-btn danger" style={{ flex: 1, padding: '10px', minWidth: '150px' }} onClick={cancelSurveyIn}>
                            ล้างข้อมูลบอร์ด (Reset)
                          </button>
                        )}
                      </>
                    ) : surveyStatus === 'running' ? (
                      <>
                        <button className="donaus-btn danger" style={{ flex: 1, padding: '10px', minWidth: '150px' }} onClick={cancelSurveyIn}>
                          หยุดและล้างบอร์ด
                        </button>
                        {telemetry.base_station && (
                          <button className="donaus-btn" style={{ flex: 1, padding: '10px', minWidth: '150px' }} onClick={revertBase}>
                            หยุดและใช้พิกัดเดิม
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button className="donaus-btn" style={{ flex: 1, padding: '10px', minWidth: '150px' }} onClick={startSurveyIn}>
                          เริ่ม Survey ใหม่
                        </button>
                        <button className="donaus-btn primary" style={{ flex: 1, padding: '10px', minWidth: '150px' }} onClick={forceUsePosition}>
                          บังคับใช้พิกัดนี้ / Use Position
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div style={{ background: 'var(--panel-bg-soft)', padding: '16px', borderRadius: 'var(--rad-sm)', border: '1px solid var(--panel-border)' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                    <TextField label="ละติจูด (Lat)" small placeholder="เช่น 13.7563" value={fixedPos.lat} onChange={(v) => setFixedPos({ ...fixedPos, lat: v })} />
                    <TextField label="ลองจิจูด (Lng)" small placeholder="เช่น 100.5018" value={fixedPos.lng} onChange={(v) => setFixedPos({ ...fixedPos, lng: v })} />
                  </div>
                  <div style={{ marginBottom: '16px' }}>
                    <TextField label="ความสูง (Alt / เมตร)" small placeholder="ความสูงจากระดับน้ำทะเล" value={fixedPos.alt} onChange={(v) => setFixedPos({ ...fixedPos, alt: v })} />
                  </div>
                  <button className="donaus-btn primary" style={{ width: '100%', padding: '10px', marginBottom: '8px' }} onClick={applyFixedPos}>
                    ใช้พิกัดที่กรอกด้านบน
                  </button>
                  <button className="donaus-btn outline" style={{ width: '100%', padding: '10px' }} onClick={forceUsePosition}>
                    ใช้พิกัดจาก Survey ล่าสุดแทน
                  </button>
                </div>
              )}
            </div>

            <ConnectSection
              title="เชื่อมต่อผ่าน Base Station (Local)"
              detail="ใช้เสาฐานที่เสียบกับเครื่องนี้ ไม่ต้องมีอินเทอร์เน็ต — ต้อง Survey-In หรือใส่พิกัดคงที่ก่อน"
              connected={rtkStatus === 'connected'}
              busy={busy}
              onClick={toggleConnection}
            />
          </div>
        )}
      </div>
    </div>
  );
}

const TextField = ({ label, value, onChange, placeholder, type = 'text', small }) => (
  <div>
    <span className="form-label" style={small ? { fontSize: '0.75rem' } : undefined}>
      {label}
    </span>
    <input type={type} className="donaus-input" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
  </div>
);

export default RtkPage;
