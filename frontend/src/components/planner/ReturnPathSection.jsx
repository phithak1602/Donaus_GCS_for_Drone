// ==========================================
// เส้นทางกลับฐาน + จุดลงจอด
// ==========================================
//
// ทำไมต้องมีแผงนี้
// ---------------
// ระบบเดิม (และ GCS ส่วนใหญ่) ปิดท้ายภารกิจด้วย RTL แล้วถือว่าจบ
// แต่ RTL ของ ArduCopter ทำแค่สองอย่าง:
//
//   1. ไต่ขึ้นถึง RTL_ALT
//   2. บิน "เส้นตรง" กลับ HOME แล้วลงจอด
//
// ทั้งสองข้อมีปัญหาในงานจริง
//
//   · เส้นตรงไม่รู้จักสิ่งกีดขวาง  เขตห้ามบินที่เราวาดไว้อยู่แค่ในเบราว์เซอร์
//     บอร์ดไม่เคยเห็น ถ้าขากลับมีเสาส่งไฟฟ้าหรืออาคารสูงกว่า RTL_ALT
//     โดรนจะบินชนโดยไม่มีอะไรเตือน
//
//   · HOME คือ "จุดที่โดรนติดอาวุธ" ไม่ใช่แท่นจอด  ถ้าติดอาวุธห่างจากแท่น
//     ไปสิบเมตร มันก็ลงห่างไปสิบเมตร ซึ่งพลาดแท่นชาร์จหรือลงบนพื้นที่ไม่ควรลง
//
// แผงนี้จึงให้ผู้ใช้คุมทั้งสองอย่างเอง: ลากเส้นทางกลับที่รู้ว่าโล่ง
// และปักพิกัดแท่นจอดจริง
import React from 'react';
import { AlertTriangle, CornerUpLeft, Home, Info, Trash2 } from 'lucide-react';
import CollapsibleSection from '../common/CollapsibleSection';
import { DRONE_DEFAULTS, MAX_LEGAL_ALT_M } from '../../config';

const Field = ({ label, hint, children }) => (
  <div style={{ flex: 1, minWidth: 0 }}>
    <span className="form-label" style={{ fontSize: '0.72rem', marginBottom: 2 }}>{label}</span>
    {children}
    {hint && <div className="field-hint">{hint}</div>}
  </div>
);

const NumField = ({ label, hint, value, onChange, min = 0, max, step = 'any' }) => (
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
 * @param {object} plan          hook ที่มี state ของเส้นทางกลับฐาน
 *        (useMissionPlan หรือ useDeliveryPlan — ทั้งสองส่ง field ชุดเดียวกัน)
 * @param {string} toolMode      เครื่องมือที่เลือกอยู่ ใช้ไฮไลต์ปุ่ม
 * @param {(mode: string) => void} onPickTool  สั่งสลับเครื่องมือบนแผนที่
 * @param {string} [step]        เลขลำดับขั้น
 * @param {string} [fallbackEnd] โหมดที่ถอยไปใช้เมื่อปิดสวิตช์นี้
 */
export function ReturnPathSection({
  plan, toolMode, onPickTool, step, fallbackEnd = DRONE_DEFAULTS.endAction,
}) {
  const {
    endAction, setEndAction,
    returnPath, setReturnPath,
    stationPoint, setStationPoint,
    returnAlt, setReturnAlt,
    stationHoverAlt, setStationHoverAlt,
    stationHoverSec, setStationHoverSec,
    returnCheck, returnStats,
  } = plan;

  const on = endAction === 'path';

  const summary = !on
    ? 'ปิดอยู่ (ใช้ RTL)'
    : `${returnStats.points} จุด · ${returnStats.distance.toFixed(0)} ม.${stationPoint ? '' : ' · ไม่มีจุดลงจอด'}`;

  return (
    <CollapsibleSection
      id="returnpath"
      title="เส้นทางกลับฐาน"
      icon={<CornerUpLeft size={15} />}
      step={step}
      accent="var(--accent-green)"
      summary={summary}
      badge={on && returnCheck.errors.length > 0
        ? <span style={{ color: 'var(--accent-red)' }}>ต้องแก้</span>
        : null}
    >
      {/* ---- เปิด/ปิดโหมด ---- */}
      <label className="check-row" style={{ marginBottom: 'var(--sp-2)' }}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => setEndAction(e.target.checked ? 'path' : fallbackEnd)}
        />
        <span>ใช้เส้นทางกลับที่วาดเอง แทน RTL</span>
      </label>
      <div className="field-hint" style={{ marginBottom: 'var(--sp-3)' }}>
        RTL บินเส้นตรงกลับจุดติดอาวุธโดยไม่รู้จักสิ่งกีดขวาง — เปิดข้อนี้เมื่อ
        ขากลับต้องอ้อมอะไร หรือต้องลงให้ตรงแท่นจอด
      </div>

      {on && (
        <>
          {/* ---- เส้นทางกลับ ---- */}
          <div className="panel-card">
            <div className="card-title">
              <CornerUpLeft size={14} /> เส้นทางที่จะบินกลับ
            </div>
            {returnPath.length === 0 ? (
              <p className="field-hint" style={{ marginTop: 0 }}>
                ยังไม่ได้วาด — กดปุ่มล่างนี้แล้วคลิกบนแผนที่ไล่กลับมาทางสถานี
                เส้นจะเริ่มลากจากจุดสุดท้ายของภารกิจ (END) ให้เอง
                จบด้วยปุ่ม “ยืนยัน / จบการวาด”
              </p>
            ) : (
              <div className="stat-rows" style={{ marginBottom: 'var(--sp-2)' }}>
                <Row label="จำนวนจุดที่วาด" value={`${returnStats.points} จุด`} />
                <Row
                  label="ระยะทางขากลับ"
                  value={`${returnStats.distance.toFixed(0)} ม.`}
                />
                {/* ขาแรกที่ระบบต่อให้จากจุด END — ไม่ได้วาดเอง จึงต้องบอกให้รู้ */}
                {returnStats.leadInM > 0 && (
                  <Row
                    label="— ขาแรกจากจุด END"
                    value={`${returnStats.leadInM.toFixed(0)} ม.`}
                  />
                )}
              </div>
            )}
            <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>
              <button
                className={`donaus-btn${toolMode === 'return' ? ' primary' : ''}`}
                style={{ flex: 1 }}
                onClick={() => onPickTool('return')}
              >
                <CornerUpLeft size={14} /> {returnPath.length > 0 ? 'วาดใหม่' : 'วาดเส้นทางกลับ'}
              </button>
              {returnPath.length > 0 && (
                <button
                  className="donaus-btn danger-soft"
                  onClick={() => setReturnPath([])}
                  title="ลบเส้นทางกลับ"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>

          {/* ---- จุดลงจอด ---- */}
          <div className="panel-card">
            <div className="card-title">
              <Home size={14} /> จุดลงจอด (สถานี)
            </div>
            {stationPoint ? (
              <div className="stat-rows" style={{ marginBottom: 'var(--sp-2)' }}>
                <Row
                  label="พิกัด"
                  value={`${stationPoint[0].toFixed(6)}, ${stationPoint[1].toFixed(6)}`}
                />
              </div>
            ) : (
              <p className="field-hint" style={{ marginTop: 0 }}>
                ยังไม่ได้ปัก — กดปุ่มล่างนี้แล้วคลิกตรงแท่นจอดบนแผนที่ (คลิกเดียวจบ)
              </p>
            )}
            <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>
              <button
                className={`donaus-btn${toolMode === 'station' ? ' primary' : ''}`}
                style={{ flex: 1 }}
                onClick={() => onPickTool('station')}
              >
                <Home size={14} /> {stationPoint ? 'ย้ายจุดลงจอด' : 'ปักจุดลงจอด'}
              </button>
              {stationPoint && (
                <button
                  className="donaus-btn danger-soft"
                  onClick={() => setStationPoint(null)}
                  title="ลบจุดลงจอด"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>

          {/* ---- ความสูงขากลับ + ท่าลงจอด ---- */}
          <div style={{ display: 'flex', gap: 'var(--sp-2)', marginBottom: 'var(--sp-2)' }}>
            <NumField
              label="ความสูงขากลับ (ม.)"
              value={returnAlt}
              onChange={setReturnAlt}
              min={DRONE_DEFAULTS.minAlt}
              max={MAX_LEGAL_ALT_M}
              step={1}
            />
            <NumField
              label="ลอยนิ่งเหนือสถานี (ม.)"
              value={stationHoverAlt}
              onChange={setStationHoverAlt}
              min={DRONE_DEFAULTS.minAlt}
              step={1}
            />
          </div>
          <div className="field-hint" style={{ marginBottom: 'var(--sp-2)' }}>
            ขากลับตั้งสูงกว่าขาไปได้ เพราะไม่ต้องเก็บข้อมูลอะไรแล้ว — ยิ่งสูง
            ยิ่งพ้นสิ่งกีดขวาง และแยกชั้นกับขาไปถ้าเส้นทางทับกัน
          </div>

          <NumField
            label="ลอยรอก่อนลงจอด (วินาที)"
            value={stationHoverSec}
            onChange={setStationHoverSec}
            min={0}
            max={120}
            step={1}
            hint="ให้ตัวคุมตำแหน่งหยุดการไถลก่อนเริ่มลง — 0 = ลงทันทีที่ถึง (เสี่ยงลงเยื้องแท่น)"
          />

          {/* ---- ลำดับคำสั่งที่จะถูกส่งจริง ---- */}
          {/* ให้เห็นผลลัพธ์เป็นภาษาคนก่อนอัปโหลด ไม่ต้องไปเดาจากตารางภารกิจ */}
          <div className="alert-box info" style={{ marginTop: 'var(--sp-3)' }}>
            <Info size={13} />
            <span>
              ท้ายภารกิจจะถูกต่อเป็น:{' '}
              {returnPath.length > 0
                && `บินตามเส้นทางกลับ ${returnPath.length} จุด ที่ ${Number(returnAlt) || 0} ม. → `}
              {stationPoint ? (
                <>
                  {Number(stationHoverSec) > 0
                    ? `ลอยรอ ${Number(stationHoverSec)} วิ ที่ ${Number(stationHoverAlt) || 0} ม. เหนือสถานี`
                    : `เข้าจุดสถานีที่ ${Number(stationHoverAlt) || 0} ม.`}
                  {' → ลงจอด (LAND) ที่พิกัดสถานี'}
                </>
              ) : 'RTL (เพราะยังไม่ได้ปักจุดลงจอด)'}
            </span>
          </div>

          {returnCheck.errors.map((e) => (
            <div key={e} className="alert-box danger">
              <AlertTriangle size={14} /> <span>{e}</span>
            </div>
          ))}
          {returnCheck.warnings.map((w) => (
            <div key={w} className="alert-box warn">
              <AlertTriangle size={14} /> <span>{w}</span>
            </div>
          ))}
        </>
      )}
    </CollapsibleSection>
  );
}

export default ReturnPathSection;
