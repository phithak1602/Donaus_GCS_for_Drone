// ==========================================
// ตั้งค่าความสูงของภารกิจ — ส่วนที่ระบบรถไม่เคยมี
// ==========================================
//
// ในระบบรถ ความสูงเป็นตัวเลขที่เขียนลงไฟล์เฉย ๆ  ของโดรนมันคือคำสั่งจริง
// แผงนี้จึงต้องแสดงสามอย่างพร้อมกันเสมอ
//
//   1. ตั้งค่าอะไรได้บ้าง  (บินขึ้น · ความสูงภารกิจ · จบภารกิจยังไง)
//   2. ผลที่ได้หน้าตายังไง (กราฟโปรไฟล์ความสูงตลอดเส้นทาง)
//   3. อันตรายตรงไหน       (จุดที่ต่ำเกิน สูงเกินรั้ว หรือเกินกฎหมาย)
//
// ข้อ 2 สำคัญกว่าที่คิด — ตัวเลข "30 เมตร" ในช่องกรอกไม่ได้บอกว่าโดรนจะไต่กี่ครั้ง
// หรือร่วงลงตรงไหน กราฟบอกได้ในแวบเดียว
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Mountain, Plane } from 'lucide-react';
import CollapsibleSection from '../common/CollapsibleSection';
import { ALT_MODES } from '../../lib/altitude';
import { ALT_FRAMES, DRONE_DEFAULTS, END_ACTIONS, MAX_LEGAL_ALT_M } from '../../config';

const Field = ({ label, hint, children }) => (
  <div style={{ flex: 1, minWidth: 0 }}>
    <span className="form-label" style={{ fontSize: '0.72rem', marginBottom: 2 }}>{label}</span>
    {children}
    {hint && <div className="field-hint">{hint}</div>}
  </div>
);

const NumField = ({ label, hint, value, onChange, step = 'any', min = 0, max }) => (
  <Field label={label} hint={hint}>
    <input
      type="number" min={min} max={max} step={step} className="donaus-input"
      value={value} onChange={(e) => onChange(e.target.value)}
    />
  </Field>
);

/**
 * กราฟโปรไฟล์ความสูงตลอดเส้นทาง
 *
 * วาดเป็น SVG ตรง ๆ ไม่ต้องพึ่งไลบรารีกราฟ เพราะสิ่งที่ต้องเห็นมีแค่รูปทรง
 * ของเส้นกับเส้นอ้างอิงสองเส้น (ระดับต่ำสุดที่ปลอดภัย และเพดานที่บินได้)
 */
function AltitudeProfile({ altitudes, takeoffAlt, minAlt, ceiling }) {
  const path = useMemo(() => {
    if (!altitudes || altitudes.length === 0) return null;
    const series = [Number(takeoffAlt) || 0, ...altitudes];
    const hi = Math.max(...series, Number(ceiling) || 0, 1);
    const lo = Math.min(...series, 0);
    const span = hi - lo || 1;
    const W = 100;
    const H = 46;
    const x = (i) => (series.length > 1 ? (i / (series.length - 1)) * W : 0);
    const y = (v) => H - ((v - lo) / span) * H;
    const line = series.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
    const area = `${line} L${W},${H} L0,${H} Z`;
    return {
      line, area, hi, lo, W, H,
      minY: minAlt > 0 && minAlt >= lo && minAlt <= hi ? y(minAlt) : null,
      ceilY: ceiling > 0 && ceiling >= lo && ceiling <= hi ? y(ceiling) : null,
    };
  }, [altitudes, takeoffAlt, minAlt, ceiling]);

  if (!path) return null;

  return (
    <div className="alt-profile">
      {/*
        มุมโค้งบน svg เอง ไม่ใช่บนกล่องที่ครอบ

        พื้นที่ระบายสีใต้เส้น (path.area) ปิดรูปด้วย L W,H -> L 0,H -> Z
        ซึ่งได้มุมล่างซ้ายกับล่างขวาเป็นมุมฉากคม  ตัดด้วยรัศมีที่ตัว svg
        แก้ได้ตรงจุดโดยไม่ต้องไปยุ่งกับสูตรสร้าง path
      */}
      <svg
        viewBox={`0 0 ${path.W} ${path.H}`}
        preserveAspectRatio="none"
        style={{ width: '100%', height: 64, borderRadius: 'var(--rad-xs)', overflow: 'hidden' }}
      >
        <path d={path.area} fill="rgba(106,165,250,0.18)" />
        {path.ceilY != null && (
          <line x1="0" y1={path.ceilY} x2={path.W} y2={path.ceilY} stroke="var(--accent-red)" strokeWidth="0.6" strokeDasharray="2 2" />
        )}
        {path.minY != null && (
          <line x1="0" y1={path.minY} x2={path.W} y2={path.minY} stroke="var(--accent-yellow)" strokeWidth="0.6" strokeDasharray="2 2" />
        )}
        <path d={path.line} fill="none" stroke="var(--accent-primary)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="alt-profile-axis">
        <span>บินขึ้น</span>
        <span>สูงสุด {path.hi.toFixed(0)} ม.</span>
        <span>จุดสุดท้าย</span>
      </div>
    </div>
  );
}

export function AltitudeSection({ plan, profile, step }) {
  const {
    altMode, setAltMode,
    cruiseAlt, setCruiseAlt,
    endAlt, setEndAlt,
    takeoffAlt, setTakeoffAlt,
    autoTakeoff, setAutoTakeoff,
    endAction, setEndAction,
    altFrameId, setAltFrameId,
    altFrame,
    altitudes,
    altOverrideList, setPointAlt, clearPointAltByKey, clearPointAlts,
    altCheck,
    altStats,
    uploadPlan,
  } = plan;

  const [editIndex, setEditIndex] = useState('');
  const [editAlt, setEditAlt] = useState('');

  const { list: overrides, orphans } = altOverrideList;
  const pointCount = uploadPlan.points.length;
  const ceiling = profile?.fenceAltMax || MAX_LEGAL_ALT_M;

  const applyOverride = () => {
    const i = Number(editIndex) - 1;    // ผู้ใช้เห็นเลขจุดเริ่มที่ 1
    if (!Number.isInteger(i) || i < 0 || i >= pointCount) {
      alert(`เลขจุดต้องอยู่ระหว่าง 1 ถึง ${pointCount}`);
      return;
    }
    setPointAlt(i, editAlt === '' ? null : Number(editAlt));
    setEditAlt('');
  };

  return (
    <CollapsibleSection
      id="alt"
      title="ความสูงการบิน"
      icon={<Mountain size={15} />}
      step={step}
      accent="var(--accent-primary)"
      summary={altStats.flat
        ? `${Number(cruiseAlt) || 0} ม. ทุกจุด`
        : `${altStats.min.toFixed(0)}–${altStats.max.toFixed(0)} ม.`}
      badge={altCheck.errors.length > 0 ? `อันตราย ${altCheck.errors.length}` : null}
      defaultOpen
    >
      {/* ---- บินขึ้น ---- */}
      <label className="check-row">
        <input type="checkbox" checked={autoTakeoff} onChange={(e) => setAutoTakeoff(e.target.checked)} />
        <span>
          ใส่คำสั่งบินขึ้นอัตโนมัติ (NAV_TAKEOFF)
          <div className="field-hint">
            ArduCopter จะไม่ออกตัวจากพื้นในโหมด AUTO ถ้ารายการแรกไม่ใช่คำสั่งนี้
            {' '}— ปิดไว้เฉพาะเมื่อจะยกโดรนขึ้นเองด้วยโหมด LOITER ก่อนสลับเป็น AUTO
          </div>
        </span>
      </label>

      <div className="field-row">
        {autoTakeoff && (
          <NumField
            label="ความสูงตอนบินขึ้น (ม.)"
            hint="ไต่ถึงระดับนี้ก่อนออกเดินทาง"
            value={takeoffAlt}
            onChange={setTakeoffAlt}
            step="1"
            min={1}
          />
        )}
        <NumField
          label={altMode === 'ramp' ? 'ความสูงจุดแรก (ม.)' : 'ความสูงภารกิจ (ม.)'}
          hint={`ปลอดภัยขั้นต่ำ ${DRONE_DEFAULTS.minAlt} ม.`}
          value={cruiseAlt}
          onChange={setCruiseAlt}
          step="1"
          min={1}
        />
      </div>

      {/* ---- รูปแบบการไล่ความสูง ---- */}
      <Field label="รูปแบบความสูงตลอดเส้นทาง">
        <select className="donaus-input" value={altMode} onChange={(e) => setAltMode(e.target.value)}>
          {ALT_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </Field>
      <div className="field-hint" style={{ marginBottom: 10 }}>
        {(ALT_MODES.find((m) => m.id === altMode) || {}).hint}
      </div>

      {altMode === 'ramp' && (
        <NumField
          label="ความสูงจุดสุดท้าย (ม.)"
          hint="ไต่/ร่วงแบบเชิงเส้นตามระยะทาง ไม่ใช่ตามลำดับจุด"
          value={endAlt}
          onChange={setEndAlt}
          step="1"
          min={1}
        />
      )}

      {/* ---- ความสูงรายจุด ---- */}
      {altMode === 'manual' && (
        <div className="inset-box" style={{ marginBottom: 12 }}>
          <div className="inset-title">ตั้งความสูงเฉพาะจุด</div>
          <div className="field-hint" style={{ marginBottom: 8 }}>
            คลิกหมุดบนแผนที่เพื่อเลือกจุด หรือพิมพ์เลขจุดที่นี่
            {' '}(ตอนนี้มี {pointCount} จุด) — เว้นช่องความสูงว่างแล้วกดตั้งค่า
            {' '}เพื่อคืนจุดนั้นกลับไปใช้ค่ากลาง
          </div>
          <div className="field-row" style={{ alignItems: 'flex-end' }}>
            <NumField label="จุดที่" value={editIndex} onChange={setEditIndex} step="1" min={1} max={pointCount} />
            <NumField label="ความสูง (ม.)" value={editAlt} onChange={setEditAlt} step="1" min={0} />
            <button className="donaus-btn" style={{ height: 38 }} onClick={applyOverride}>ตั้งค่า</button>
          </div>
          {(overrides.length > 0 || orphans > 0) && (
            <div style={{ marginTop: 8 }}>
              {overrides.length > 0 && (
                <>
                  <div className="field-hint" style={{ marginBottom: 4 }}>
                    กำหนดเองแล้ว {overrides.length} จุด
                  </div>
                  <div className="chip-row">
                    {overrides.slice(0, 12).map((o) => (
                      <button
                        key={o.key}
                        className="chip"
                        title="กดเพื่อลบค่าที่กำหนดเอง"
                        onClick={() => clearPointAltByKey(o.key)}
                      >
                        จุด {o.index + 1}: {o.alt} ม. ✕
                      </button>
                    ))}
                  </div>
                  {overrides.length > 12 && (
                    <div className="field-hint">…และอีก {overrides.length - 12} จุด</div>
                  )}
                </>
              )}

              {/*
                ค่าที่ตั้งไว้กับจุดที่ไม่อยู่บนเส้นทางแล้ว ต้องบอก ไม่ใช่เงียบ
                เกิดเมื่อตัวลดจุดตัดจุดนั้นออก หรือผู้ใช้ลากหมุดย้ายไป
                ผู้ใช้จะได้รู้ว่าค่าที่ตั้งไว้ไม่มีผลแล้ว แทนที่จะคิดว่ายังมีอยู่
              */}
              {orphans > 0 && (
                <div className="alert-box warn" style={{ marginTop: 8 }}>
                  <AlertTriangle size={13} />
                  <span>
                    มีความสูงที่ตั้งไว้ {orphans} ค่าที่ไม่มีจุดรองรับแล้ว (จุดนั้นถูกตัดออก
                    หรือถูกลากย้ายไป) — ค่าเหล่านี้จะไม่ถูกใช้
                  </span>
                </div>
              )}

              <button
                className="donaus-btn outline"
                style={{ width: '100%', marginTop: 8, padding: 8, fontSize: '0.75rem' }}
                onClick={clearPointAlts}
              >
                ล้างค่าที่กำหนดเองทั้งหมด
              </button>
            </div>
          )}
        </div>
      )}

      {/* ---- เฟรมความสูง ---- */}
      <Field label="ความสูงนับจากอะไร">
        <select className="donaus-input" value={altFrameId} onChange={(e) => setAltFrameId(e.target.value)}>
          {ALT_FRAMES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </Field>
      <div className="field-hint" style={{ marginBottom: 12 }}>{altFrame.hint}</div>

      {/* ---- จบภารกิจ ---- */}
      <Field label="เมื่อบินครบทุกจุดแล้ว">
        <select className="donaus-input" value={endAction} onChange={(e) => setEndAction(e.target.value)}>
          {END_ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </Field>
      <div className="field-hint" style={{ marginBottom: 12 }}>
        {(END_ACTIONS.find((a) => a.id === endAction) || {}).hint}
        {endAction === 'rtl' && profile?.rtlAlt != null && (
          <> — ตอนนี้บอร์ดตั้ง RTL_ALT ไว้ที่ <b>{profile.rtlAlt.toFixed(0)} ม.</b></>
        )}
      </div>

      {/* ---- โปรไฟล์ + สรุป ---- */}
      {altitudes.length > 0 && (
        <>
          <AltitudeProfile
            altitudes={altitudes}
            takeoffAlt={autoTakeoff ? Number(takeoffAlt) : altitudes[0]}
            minAlt={DRONE_DEFAULTS.minAlt}
            ceiling={ceiling}
          />
          <div className="stat-rows">
            <Row label="ช่วงความสูง" value={`${altStats.min.toFixed(0)} – ${altStats.max.toFixed(0)} ม.`} />
            <Row label="ไต่ขึ้นรวม" value={`${altStats.climbM.toFixed(0)} ม.`} />
            <Row label="ร่วงลงรวม" value={`${altStats.descentM.toFixed(0)} ม.`} />
          </div>
        </>
      )}

      {/* ---- คำเตือน ---- */}
      {altCheck.errors.map((e) => (
        <div key={e} className="alert-box danger">
          <AlertTriangle size={14} /> <span>{e}</span>
        </div>
      ))}
      {altCheck.warnings.map((w) => (
        <div key={w} className="alert-box warn">
          <Plane size={14} /> <span>{w}</span>
        </div>
      ))}
    </CollapsibleSection>
  );
}

const Row = ({ label, value }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className="val">{value}</span>
  </div>
);

export default AltitudeSection;
