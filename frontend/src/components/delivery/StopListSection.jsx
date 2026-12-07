// ==========================================
// รายการจุดส่ง
// ==========================================
//
// สิ่งที่แผงนี้ต้องทำได้
// -------------------
// งานส่งของจริงคือลิสต์ที่เปลี่ยนไปเรื่อย ๆ ระหว่างวัน — เพิ่มบ้านใหม่ ติ๊กว่า
// ส่งแล้ว สลับลำดับเพราะของชิ้นหนึ่งต้องถึงก่อน  แผงจึงต้องเป็นตัวจัดการลิสต์
// ไม่ใช่แค่ที่โชว์จำนวนจุด
//
// ทำไมต้องมีปุ่ม "ส่งแล้ว" แยกจากปุ่มลบ
// ---------------------------------
// ถ้ามีแต่ปุ่มลบ ผู้ใช้จะลบจุดที่ส่งเสร็จออกไป แล้วพอต้องบินรอบสองของวันนั้น
// (หรือรอบเดิมล้มเหลวกลางทาง) ก็ต้องปักจุดใหม่ทั้งหมด  การติ๊ก "ส่งแล้ว"
// เก็บพิกัดไว้แต่ตัดออกจากภารกิจรอบถัดไป ซึ่งคือสิ่งที่ต้องการจริง ๆ
import React from 'react';
import {
  ArrowDown, ArrowUp, Check, MapPin, Package, RotateCcw, Shuffle, Trash2, X,
} from 'lucide-react';
import CollapsibleSection from '../common/CollapsibleSection';
import { DELIVERY_DEFAULTS } from '../../lib/delivery';

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} กม.` : `${m.toFixed(0)} ม.`);

/**
 * @param {object} delivery       จาก useDeliveryPlan
 * @param {boolean} pickingStop   กำลังอยู่โหมดปักจุดส่งไหม
 * @param {() => void} onPickStop สลับเข้า/ออกโหมดปักจุด
 * @param {string} [step]
 */
export function StopListSection({ delivery, pickingStop, onPickStop, step }) {
  const {
    stops, pending, selectedId, setSelectedId,
    updateStop, removeStop, moveStop, toggleDone,
    optimizeOrder, clearStops, resetDone, summary,
  } = delivery;

  return (
    <CollapsibleSection
      id="deliverystops"
      title="จุดส่งของ"
      icon={<Package size={15} />}
      step={step}
      accent="var(--accent-primary)"
      summary={stops.length === 0 ? 'ยังไม่มีจุดส่ง'
        : `${pending.length} จุดที่ต้องส่ง · ${fmtDist(summary.distance)}`}
      defaultOpen
    >
      {/* ---- ปุ่มปักจุด ---- */}
      <button
        className={`donaus-btn block lg${pickingStop ? ' primary' : ''}`}
        onClick={onPickStop}
        style={{ marginBottom: 'var(--sp-2)' }}
      >
        <MapPin size={16} />
        {pickingStop ? 'กำลังปักจุด — คลิกบนแผนที่ (กดปุ่มนี้เพื่อหยุด)' : 'ปักจุดส่งบนแผนที่'}
      </button>

      {stops.length === 0 ? (
        <p className="field-hint" style={{ marginTop: 0 }}>
          กดปุ่มด้านบน แล้วคลิกตรงหน้าบ้านที่ต้องไปส่งบนแผนที่ — คลิกได้หลายจุด
          ติดกัน แต่ละคลิกคือปลายทางหนึ่งจุด
        </p>
      ) : (
        <>
          {/* ---- เครื่องมือจัดลิสต์ ---- */}
          <div style={{ display: 'flex', gap: 'var(--sp-2)', marginBottom: 'var(--sp-3)' }}>
            <button
              className="donaus-btn"
              style={{ flex: 1 }}
              onClick={optimizeOrder}
              disabled={pending.length < 3}
              title="เรียงลำดับให้ระยะทางรวมสั้นลง (เริ่มจากฐาน แล้วไล่จุดที่ใกล้ที่สุดต่อกัน)"
            >
              <Shuffle size={14} /> จัดลำดับให้สั้นลง
            </button>
            {summary.delivered > 0 && (
              <button className="donaus-btn" onClick={resetDone} title="ล้างเครื่องหมายส่งแล้วทั้งหมด">
                <RotateCcw size={14} />
              </button>
            )}
            <button className="donaus-btn danger-soft" onClick={clearStops} title="ลบจุดส่งทั้งหมด">
              <Trash2 size={14} />
            </button>
          </div>

          {/* ---- ลิสต์จุดส่ง ---- */}
          <div className="stop-list">
            {stops.map((s, i) => {
              const open = selectedId === s.id;
              // หมายเลขที่โชว์ต้องเป็นลำดับ "ในภารกิจ" ไม่ใช่ลำดับในลิสต์
              // เพราะจุดที่ส่งแล้วถูกตัดออก แล้วเลขบนหมุดกับในลิสต์จะไม่ตรงกัน
              const order = stops.slice(0, i).filter((x) => !x.done).length + 1;
              return (
                <div key={s.id} className={`stop-item${open ? ' is-open' : ''}${s.done ? ' is-done' : ''}`}>
                  <div className="stop-row">
                    <button
                      type="button"
                      className="stop-num"
                      onClick={() => toggleDone(s.id)}
                      title={s.done ? 'ยังไม่ได้ส่ง — กดเพื่อเอากลับเข้าภารกิจ' : 'ส่งแล้ว — กดเพื่อตัดออกจากภารกิจรอบถัดไป'}
                    >
                      {s.done ? <Check size={13} /> : order}
                    </button>
                    <button
                      type="button"
                      className="stop-name"
                      onClick={() => setSelectedId(open ? null : s.id)}
                      title="กดเพื่อแก้รายละเอียด"
                    >
                      <span className="stop-label">{s.label || `จุดที่ ${order}`}</span>
                      <span className="stop-meta">
                        {`ปล่อยที่ ${s.dropAlt} ม.`}
                        {s.weightKg !== '' && Number(s.weightKg) > 0 ? ` · ${s.weightKg} กก.` : ''}
                      </span>
                    </button>
                    <div className="stop-actions">
                      <button type="button" className="icon-btn sm" onClick={() => moveStop(s.id, -1)} disabled={i === 0} title="เลื่อนขึ้น">
                        <ArrowUp size={13} />
                      </button>
                      <button type="button" className="icon-btn sm" onClick={() => moveStop(s.id, 1)} disabled={i === stops.length - 1} title="เลื่อนลง">
                        <ArrowDown size={13} />
                      </button>
                      <button type="button" className="icon-btn sm danger" onClick={() => removeStop(s.id)} title="ลบจุดนี้">
                        <X size={13} />
                      </button>
                    </div>
                  </div>

                  {open && (
                    <div className="stop-edit">
                      <label className="stop-field">
                        <span>ชื่อ/ที่หมาย</span>
                        <input
                          className="donaus-input"
                          value={s.label}
                          placeholder="เช่น บ้านเลขที่ 42"
                          onChange={(e) => updateStop(s.id, { label: e.target.value })}
                        />
                      </label>
                      <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>
                        <label className="stop-field">
                          <span>ความสูงปล่อยของ (ม.)</span>
                          <input
                            className="donaus-input" type="number" min={0.5} step={0.5}
                            value={s.dropAlt}
                            onChange={(e) => updateStop(s.id, { dropAlt: e.target.value })}
                          />
                        </label>
                        <label className="stop-field">
                          <span>ลอยรอให้นิ่ง (วิ)</span>
                          <input
                            className="donaus-input" type="number" min={0} step={1}
                            value={s.settleSec}
                            onChange={(e) => updateStop(s.id, { settleSec: e.target.value })}
                          />
                        </label>
                      </div>
                      <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>
                        <label className="stop-field">
                          <span>น้ำหนักของ (กก.)</span>
                          <input
                            className="donaus-input" type="number" min={0} step={0.1}
                            value={s.weightKg}
                            placeholder="ไม่ระบุ"
                            onChange={(e) => updateStop(s.id, { weightKg: e.target.value })}
                          />
                        </label>
                        <label className="stop-field">
                          <span>พิกัด</span>
                          <input
                            className="donaus-input"
                            readOnly
                            value={`${s.lat.toFixed(6)}, ${s.lng.toFixed(6)}`}
                          />
                        </label>
                      </div>
                      <label className="stop-field">
                        <span>บันทึกเพิ่มเติม</span>
                        <input
                          className="donaus-input"
                          value={s.note}
                          placeholder="เช่น ระวังสายไฟหน้าบ้าน"
                          onChange={(e) => updateStop(s.id, { note: e.target.value })}
                        />
                      </label>
                      <div className="field-hint" style={{ marginTop: 0 }}>
                        ค่าปริยายของความสูงปล่อยคือ {DELIVERY_DEFAULTS.dropAlt} ม. —
                        ปรับเป็นรายจุดได้ เพราะบ้านแต่ละหลังมีรั้ว ต้นไม้ และหลังคาไม่เท่ากัน
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* ---- สรุป ---- */}
          <div className="stat-rows" style={{ marginTop: 'var(--sp-3)' }}>
            <Row label="จุดที่ต้องส่ง" value={`${pending.length} จุด`} />
            {summary.delivered > 0 && <Row label="ส่งแล้ว" value={`${summary.delivered} จุด`} />}
            <Row label="ระยะทางรวม" value={fmtDist(summary.distance)} />
            {summary.longestLeg > 0 && <Row label="ช่วงที่ยาวสุด" value={fmtDist(summary.longestLeg)} />}
            {summary.farthest > 0 && <Row label="ไกลจากฐานสุด" value={fmtDist(summary.farthest)} />}
            {summary.totalWeight > 0 && (
              <Row label="น้ำหนักรวมที่ต้องยก" value={`${summary.totalWeight.toFixed(1)} กก.`} />
            )}
          </div>
        </>
      )}
    </CollapsibleSection>
  );
}

const Row = ({ label, value }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className="val">{value}</span>
  </div>
);

export default StopListSection;
