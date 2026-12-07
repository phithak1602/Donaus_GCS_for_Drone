// ==========================================
// วิธีปล่อยของ + ความสูงเดินทาง
// ==========================================
//
// ส่วนนี้เป็นที่ที่ฮาร์ดแวร์กับซอฟต์แวร์มาเจอกัน  คำสั่งที่ระบบส่งไปจะทำงาน
// ก็ต่อเมื่อบอร์ดถูกตั้งค่ารองรับไว้แล้ว  ถ้าเลือกกริปเปอร์แต่ไม่ได้ตั้ง
// GRIP_ENABLE บอร์ดจะ "ข้ามคำสั่งนั้นไปเฉย ๆ" ไม่มี error ไม่มีอะไรบอก
// โดรนจะบินครบทุกจุดแล้วกลับฐานโดยที่ของยังอยู่ในลำทั้งหมด
//
// จึงต้องอธิบายข้อกำหนดของแต่ละวิธีให้ครบตรงจุดที่เลือก ไม่ใช่ซ่อนในคู่มือ
import React from 'react';
import { AlertTriangle, Info, PackageOpen } from 'lucide-react';
import CollapsibleSection from '../common/CollapsibleSection';
import { ALT_FRAMES, MAX_LEGAL_ALT_M } from '../../config';
import { DELIVERY_DEFAULTS, RELEASE_MODES } from '../../lib/delivery';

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

export function ReleaseSection({ delivery, step }) {
  const {
    releaseMode, setReleaseMode,
    servoChannel, setServoChannel,
    servoOpenPwm, setServoOpenPwm,
    servoShutPwm, setServoShutPwm,
    gripperId, setGripperId,
    placeMaxDescentM, setPlaceMaxDescentM,
    afterSec, setAfterSec,
    landWaitSec, setLandWaitSec,
    cruiseAlt, setCruiseAlt,
    takeoffAlt, setTakeoffAlt,
    autoTakeoff, setAutoTakeoff,
    altFrameId, setAltFrameId, altFrame,
    missionSpeed, setMissionSpeed,
    check,
  } = delivery;

  const mode = RELEASE_MODES.find((m) => m.id === releaseMode) || RELEASE_MODES[0];

  return (
    <CollapsibleSection
      id="deliveryrelease"
      title="วิธีปล่อยของ และความสูง"
      icon={<PackageOpen size={15} />}
      step={step}
      accent="var(--accent-yellow)"
      summary={`${mode.label.split(' (')[0]} · เดินทาง ${cruiseAlt} ม.`}
      defaultOpen
    >
      {/* ---- วิธีปล่อย ---- */}
      <Field label="ปล่อยของด้วยวิธีไหน">
        <select className="donaus-input" value={releaseMode} onChange={(e) => setReleaseMode(e.target.value)}>
          {RELEASE_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </Field>
      <div className="field-hint" style={{ marginBottom: 'var(--sp-3)' }}>{mode.hint}</div>

      {releaseMode === 'servo' && (
        <>
          <div style={{ display: 'flex', gap: 'var(--sp-2)', marginBottom: 'var(--sp-2)' }}>
            <NumField
              label="ช่องเซอร์โว"
              value={servoChannel}
              onChange={setServoChannel}
              min={1}
              max={16}
            />
            <NumField
              label="PWM ตอนปล่อย"
              value={servoOpenPwm}
              onChange={setServoOpenPwm}
              min={800}
              max={2200}
              step={50}
            />
            <NumField
              label="PWM ตอนหุบ"
              value={servoShutPwm}
              onChange={setServoShutPwm}
              min={800}
              max={2200}
              step={50}
            />
          </div>
          <div className="field-hint" style={{ marginBottom: 'var(--sp-3)' }}>
            ช่อง 9 คือ AUX1 บน Pixhawk ส่วนใหญ่ · ต้องตั้ง SERVO9_FUNCTION = 0
            ในบอร์ดก่อน ไม่งั้นช่องนั้นถูกใช้เป็นอย่างอื่นและคำสั่งจะไม่มีผล
          </div>
        </>
      )}

      {releaseMode === 'gripper' && (
        <NumField
          label="หมายเลขกริปเปอร์"
          value={gripperId}
          onChange={setGripperId}
          min={1}
          max={4}
          hint="ต้องตั้ง GRIP_ENABLE = 1 และกำหนดชนิดกริปเปอร์ในบอร์ดไว้แล้ว"
        />
      )}

      {releaseMode === 'place' && (
        <NumField
          label="ระยะลดระดับสูงสุด (ม.)"
          value={placeMaxDescentM}
          onChange={setPlaceMaxDescentM}
          min={1}
          max={30}
          hint="โดรนจะลดระดับลงได้ไม่เกินนี้เพื่อหาพื้น — ถ้าลงครบระยะแล้วยังไม่แตะ มันจะยกเลิกและไต่กลับขึ้นมา"
        />
      )}

      {releaseMode === 'land' && (
        <NumField
          label="รอที่พื้นก่อนบินขึ้นต่อ (วิ)"
          value={landWaitSec}
          onChange={setLandWaitSec}
          min={0}
          max={300}
          hint="เวลาให้คนมาหยิบของก่อนโดรนจะบินขึ้นไปจุดถัดไป"
        />
      )}

      {(releaseMode === 'servo' || releaseMode === 'gripper') && (
        <NumField
          label="รอหลังสั่งปล่อย (วิ)"
          value={afterSec}
          onChange={setAfterSec}
          min={0}
          max={60}
          hint="ให้กลไกทำงานจบก่อนไต่ขึ้น — ถ้าไต่เร็วเกินไปทั้งที่ของยังค้างตะขอ ของจะแกว่งกระแทกตัวโดรน"
        />
      )}

      {/* ---- ความสูง ---- */}
      <div className="panel-group-label">ความสูงและความเร็ว</div>

      <div style={{ display: 'flex', gap: 'var(--sp-2)', marginBottom: 'var(--sp-2)' }}>
        <NumField
          label="ความสูงเดินทาง (ม.)"
          value={cruiseAlt}
          onChange={setCruiseAlt}
          min={5}
          max={MAX_LEGAL_ALT_M}
        />
        <NumField
          label="ความเร็วภารกิจ (ม./วิ)"
          value={missionSpeed}
          onChange={setMissionSpeed}
          min={0}
          max={20}
          step={0.5}
        />
      </div>
      <div className="field-hint" style={{ marginBottom: 'var(--sp-3)' }}>
        ความสูงเดินทางคือความสูงตอนบินระหว่างจุดส่ง ต้องพ้นหลังคาบ้าน ต้นไม้
        และสายไฟทุกจุดที่เส้นทางผ่าน — ไม่ใช่แค่ตรงจุดส่ง
        · เว้นช่องความเร็วว่างไว้เพื่อใช้ค่า WPNAV_SPEED ของบอร์ด
      </div>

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
          hint="ไต่ขึ้นถึงระดับนี้ก่อนออกเดินทางไปจุดส่งแรก"
        />
      )}
      {!autoTakeoff && (
        <div className="alert-box warn">
          <AlertTriangle size={13} />
          <span>
            ไม่มี NAV_TAKEOFF เป็นรายการแรก ArduCopter จะไม่ยอมออกตัวจากพื้นใน
            โหมด AUTO — ต้องยกโดรนขึ้นด้วยมือ (LOITER) ก่อนแล้วสลับเป็น AUTO
          </span>
        </div>
      )}

      <Field label="ความสูงนับจากอะไร">
        <select className="donaus-input" value={altFrameId} onChange={(e) => setAltFrameId(e.target.value)}>
          {ALT_FRAMES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </Field>
      <div className="field-hint" style={{ marginBottom: 'var(--sp-2)' }}>{altFrame.hint}</div>

      {/* ---- คำเตือนจากด่านตรวจ ---- */}
      {check.errors.map((e) => (
        <div key={e} className="alert-box danger">
          <AlertTriangle size={14} /> <span>{e}</span>
        </div>
      ))}
      {check.warnings.map((w) => (
        <div key={w} className="alert-box warn">
          <Info size={14} /> <span>{w}</span>
        </div>
      ))}

      <div className="field-hint" style={{ marginTop: 'var(--sp-2)' }}>
        ทุกจุดส่งจะได้ลำดับคำสั่งเหมือนกัน: เข้าใกล้ที่ความสูงเดินทาง →
        ลดระดับลงมาที่ความสูงปล่อยแล้วลอยรอให้นิ่ง → ปล่อยของ →
        ไต่กลับขึ้นความสูงเดินทางก่อนไปจุดถัดไป  (ค่าปริยายลอยรอ{' '}
        {DELIVERY_DEFAULTS.settleSec} วิ)
      </div>
    </CollapsibleSection>
  );
}

export default ReleaseSection;
