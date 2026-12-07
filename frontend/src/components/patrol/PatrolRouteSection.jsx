// ==========================================
// เส้นทางลาดตระเวน + ความสูง
// ==========================================
//
// ต่างจากแผงของหน้าวางแผนการบินตรงไหน
// --------------------------------
// หน้าวางแผนคำนวณเส้นทางให้จากพื้นที่ที่วาด ผู้ใช้จึงต้องตั้งค่าเยอะ
// (ระยะห่างแนวบิน · องศาการกวาด · กล้อง · การลดจุด)
//
// ลาดตระเวนไม่มีอะไรให้คำนวณ — เส้นที่วาดคือเส้นที่บิน ผู้ใช้เลือกเองว่า
// จะผ่านตรงไหนบ้าง แผงนี้จึงเหลือแค่สามเรื่อง: เส้นทาง · ความสูง · ลอยดูนานแค่ไหน
import React from 'react';
import { AlertTriangle, Route, Timer, Trash2 } from 'lucide-react';
import CollapsibleSection from '../common/CollapsibleSection';
import { ALT_FRAMES, MAX_LEGAL_ALT_M, DRONE_DEFAULTS } from '../../config';
import { formatDuration } from '../../lib/missionTime';

const Field = ({ label, hint, children }) => (
  <div style={{ flex: 1, minWidth: 0 }}>
    <span className="form-label" style={{ fontSize: '0.72rem', marginBottom: 2 }}>{label}</span>
    {children}
    {hint && <div className="field-hint">{hint}</div>}
  </div>
);

const NumField = ({ label, hint, value, onChange, min = 0, max, step = 1 }) => (
  <Field label={label} hint={hint}>
    <input
      type="number" min={min} max={max} step={step} className="donaus-input"
      value={value} onChange={(e) => onChange(e.target.value)}
    />
  </Field>
);

const Row = ({ label, value }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className="val">{value}</span>
  </div>
);

/**
 * @param {object} plan       จาก usePatrolPlan
 * @param {string} toolMode   เครื่องมือที่เลือกอยู่
 * @param {(m:string)=>void} onPickTool
 * @param {string} [step]
 */
export function PatrolRouteSection({ plan, toolMode, onPickTool, step }) {
  const {
    savedLine, setSavedLine, distance, est,
    cruiseAlt, setCruiseAlt,
    takeoffAlt, setTakeoffAlt,
    autoTakeoff, setAutoTakeoff,
    altFrameId, setAltFrameId, altFrame,
    loiterSec, setLoiterSec,
    missionSpeed, setMissionSpeed,
  } = plan;

  const lowAlt = Number(cruiseAlt) < DRONE_DEFAULTS.minAlt;
  const overLegal = Number(cruiseAlt) > MAX_LEGAL_ALT_M;

  return (
    <CollapsibleSection
      id="patrolroute"
      title="เส้นทางลาดตระเวน"
      icon={<Route size={15} />}
      step={step}
      accent="var(--accent-primary)"
      summary={savedLine.length > 0
        ? `${savedLine.length} จุด · ${distance.toFixed(0)} ม. · ${cruiseAlt} ม.`
        : 'ยังไม่ได้วาดเส้นทาง'}
      defaultOpen
    >
      {/* ---- เส้นทาง ---- */}
      <div className="panel-card">
        <div className="card-title">
          <Route size={14} /> จุดตรวจตามเส้นทาง
        </div>
        {savedLine.length === 0 ? (
          <p className="field-hint" style={{ marginTop: 0 }}>
            กดปุ่มล่างนี้แล้วคลิกบนแผนที่ไล่ไปตามเส้นทางที่ต้องการให้โดรนตรวจ
            จบด้วยปุ่ม &ldquo;ยืนยัน / จบการวาด&rdquo;
          </p>
        ) : (
          <div className="stat-rows" style={{ marginBottom: 'var(--sp-2)' }}>
            <Row label="จำนวนจุดตรวจ" value={`${savedLine.length} จุด`} />
            <Row label="ระยะทางหนึ่งรอบ" value={`${distance.toFixed(0)} ม.`} />
            {est.seconds > 0 && <Row label="เวลาบินหนึ่งรอบ" value={formatDuration(est.seconds)} />}
            {est.holdSeconds > 0 && (
              <Row label="— เวลาลอยดูรวม" value={formatDuration(est.holdSeconds)} />
            )}
          </div>
        )}
        <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>
          <button
            className={`donaus-btn${toolMode === 'line' ? ' primary' : ''}`}
            style={{ flex: 1 }}
            onClick={() => onPickTool('line')}
          >
            <Route size={14} /> {savedLine.length > 0 ? 'วาดใหม่' : 'วาดเส้นทาง'}
          </button>
          {savedLine.length > 0 && (
            <button className="donaus-btn danger-soft" onClick={() => setSavedLine([])} title="ลบเส้นทาง">
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>

      {/* ---- ลอยดูที่จุดตรวจ ---- */}
      <div className="panel-card">
        <div className="card-title">
          <Timer size={14} /> ลอยดูที่จุดตรวจ
        </div>
        <NumField
          label="ลอยนิ่งแต่ละจุดกี่วินาที"
          value={loiterSec}
          onChange={setLoiterSec}
          min={0}
          max={120}
          hint="0 = บินผ่านไปเลย · ตั้งค่ามากกว่า 0 เมื่อต้องการเวลาให้คนดูภาพจากกล้องทัน"
        />
        {Number(loiterSec) > 0 && savedLine.length > 0 && (
          <div className="field-hint" style={{ marginTop: 'var(--sp-2)' }}>
            {savedLine.length} จุด × {Number(loiterSec)} วิ = เพิ่มเวลาบิน
            {' '}<b>{formatDuration(savedLine.length * Number(loiterSec))}</b> ต่อรอบ
          </div>
        )}
      </div>

      {/* ---- ความสูง ---- */}
      <div className="panel-group-label">ความสูงและความเร็ว</div>

      <div style={{ display: 'flex', gap: 'var(--sp-2)', marginBottom: 'var(--sp-2)' }}>
        <NumField
          label="ความสูงลาดตระเวน (ม.)"
          value={cruiseAlt}
          onChange={setCruiseAlt}
          min={DRONE_DEFAULTS.minAlt}
          max={MAX_LEGAL_ALT_M}
        />
        <NumField
          label="ความเร็ว (ม./วิ)"
          value={missionSpeed}
          onChange={setMissionSpeed}
          min={0}
          max={20}
          step={0.5}
        />
      </div>
      <div className="field-hint" style={{ marginBottom: 'var(--sp-3)' }}>
        ลาดตระเวนมักบินสูงกว่างานสำรวจ เพราะเน้นมองให้กว้าง ไม่ได้เน้นรายละเอียด
        · เว้นช่องความเร็วว่างไว้เพื่อใช้ค่า WPNAV_SPEED ของบอร์ด
      </div>

      {lowAlt && (
        <div className="alert-box danger">
          <AlertTriangle size={14} />
          <span>ความสูง {cruiseAlt} ม. ต่ำกว่าเกณฑ์ปลอดภัย {DRONE_DEFAULTS.minAlt} ม. — ใกล้ต้นไม้และสายไฟ</span>
        </div>
      )}
      {overLegal && (
        <div className="alert-box danger">
          <AlertTriangle size={14} />
          <span>ความสูง {cruiseAlt} ม. เกินเพดาน {MAX_LEGAL_ALT_M} ม. ตามกฎการบินโดรนของ CAAT</span>
        </div>
      )}

      <label className="check-row" style={{ marginBottom: 'var(--sp-2)' }}>
        <input type="checkbox" checked={autoTakeoff} onChange={(e) => setAutoTakeoff(e.target.checked)} />
        <span>ใส่คำสั่งบินขึ้นอัตโนมัติ (NAV_TAKEOFF)</span>
      </label>
      {autoTakeoff && (
        <NumField
          label="ความสูงตอนบินขึ้น (ม.)"
          value={takeoffAlt}
          onChange={setTakeoffAlt}
          min={2}
          max={MAX_LEGAL_ALT_M}
        />
      )}
      {!autoTakeoff && (
        <div className="alert-box warn">
          <AlertTriangle size={13} />
          <span>
            ไม่มี NAV_TAKEOFF เป็นรายการแรก ArduCopter จะไม่ยอมออกตัวจากพื้นในโหมด AUTO
          </span>
        </div>
      )}

      <Field label="ความสูงนับจากอะไร">
        <select className="donaus-input" value={altFrameId} onChange={(e) => setAltFrameId(e.target.value)}>
          {ALT_FRAMES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </Field>
      <div className="field-hint">{altFrame.hint}</div>
    </CollapsibleSection>
  );
}

export default PatrolRouteSection;
