// ==========================================
// ตั้งค่าเส้นทางบิน (ทิศทาง / ระยะห่างแนวบิน / องศา / เขตห้ามบิน)
// ==========================================
//
// ต่างจากระบบรถตรงที่ "ระยะห่างแนวบิน" ไม่ใช่ค่าคงที่ของตัวเครื่องอีกต่อไป
// ถ้าเปิดโหมดสำรวจ ระยะห่างจะคำนวณจากกล้องกับความสูงที่ตั้งไว้ในแผงความสูง
// เพราะนั่นคือสิ่งที่ตัดสินว่าภาพจะซ้อนกันพอให้ต่อติดไหม
import React from 'react';
import { Camera, Settings, Trash2, Map as MapIcon } from 'lucide-react';
import CollapsibleSection from '../common/CollapsibleSection';
import { CAMERA_PRESETS } from '../../config';

export function PathSettingsSection({
  plan,
  step,
  showSweepOptions,
  onGenerate,
  onClear,
  onOpenMissionManager,
}) {
  const {
    sweepDirection, setSweepDirection,
    sweepStartH, setSweepStartH,
    sweepStartV, setSweepStartV,
    sweepSpacing, setSweepSpacing,
    effectiveSpacing,
    obstacleClearance, setObstacleClearance,
    smoothCorners, setSmoothCorners,
    cornerRadius, setCornerRadius,
    cornerMinRadius, setCornerMinRadius,
    cornerTurns,
    sweepAngle, setSweepAngle,
    surveyMode, setSurveyMode,
    cameraId, setCameraId,
    sideOverlap, setSideOverlap,
    frontOverlap, setFrontOverlap,
    camTrigger, setCamTrigger,
    survey,
    cruiseAlt,
    uploadPlan,
  } = plan;

  return (
    <CollapsibleSection
      id="path"
      title="ตั้งค่าเส้นทางบิน"
      icon={<Settings size={15} />}
      step={step}
      summary={`ห่าง ${effectiveSpacing} ม. · เอียง ${sweepAngle}° · เผื่อ ${obstacleClearance} ม.`}
      defaultOpen
    >
      {showSweepOptions && (
        <div style={{ marginBottom: '16px' }}>
          <span className="form-label" style={{ fontSize: '0.75rem' }}>ทิศทางการบินกวาดพื้นที่</span>
          <div className="tool-group" style={{ marginBottom: '8px' }}>
            <button
              className={`donaus-btn ${sweepDirection === 'horizontal' ? 'active' : ''}`}
              onClick={() => setSweepDirection('horizontal')}
            >
              แนวนอน
            </button>
            <button
              className={`donaus-btn ${sweepDirection === 'vertical' ? 'active' : ''}`}
              onClick={() => setSweepDirection('vertical')}
            >
              แนวตั้ง
            </button>
          </div>

          <span className="form-label" style={{ fontSize: '0.75rem' }}>จุดเริ่มต้นการบิน</span>
          <div className="tool-group">
            {sweepDirection === 'horizontal' ? (
              <>
                <button className={`donaus-btn ${sweepStartH === 'top' ? 'active' : ''}`} onClick={() => setSweepStartH('top')}>
                  บนลงล่าง
                </button>
                <button className={`donaus-btn ${sweepStartH === 'bottom' ? 'active' : ''}`} onClick={() => setSweepStartH('bottom')}>
                  ล่างขึ้นบน
                </button>
              </>
            ) : (
              <>
                <button className={`donaus-btn ${sweepStartV === 'left' ? 'active' : ''}`} onClick={() => setSweepStartV('left')}>
                  ซ้ายไปขวา
                </button>
                <button className={`donaus-btn ${sweepStartV === 'right' ? 'active' : ''}`} onClick={() => setSweepStartV('right')}>
                  ขวาไปซ้าย
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- โหมดสำรวจ: ให้กล้องเป็นตัวกำหนดระยะห่างแนวบิน ---- */}
      <label className="check-row">
        <input type="checkbox" checked={surveyMode} onChange={(e) => setSurveyMode(e.target.checked)} />
        <span>
          โหมดสำรวจ/ถ่ายภาพทางอากาศ
          <div className="field-hint">
            คำนวณระยะห่างแนวบินจากกล้องกับความสูง แทนการกรอกเอง
            {' '}— ถ้าแนวบินห่างเกินกว่าที่กล้องครอบคลุม ภาพจะต่อไม่ติดเป็นแถบ ๆ
            {' '}ซึ่งรู้ตัวตอนกลับมาประมวลผลแล้ว ต้องออกไปบินใหม่ทั้งงาน
          </div>
        </span>
      </label>

      {surveyMode ? (
        <div className="inset-box" style={{ marginBottom: 16 }}>
          <div className="inset-title"><Camera size={13} /> กล้องและการซ้อนภาพ</div>
          <span className="form-label" style={{ fontSize: '0.72rem' }}>กล้องที่ติดตั้ง</span>
          <select className="donaus-input" value={cameraId} onChange={(e) => setCameraId(e.target.value)}>
            {CAMERA_PRESETS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>

          <div className="field-row" style={{ marginTop: 10 }}>
            <div style={{ flex: 1 }}>
              <span className="form-label" style={{ fontSize: '0.72rem' }}>ซ้อนข้าง (%)</span>
              <input
                type="number" min="0" max="95" step="5" className="donaus-input"
                value={sideOverlap} onChange={(e) => setSideOverlap(e.target.value)}
              />
              <div className="field-hint">คุมระยะห่างแนวบิน</div>
            </div>
            <div style={{ flex: 1 }}>
              <span className="form-label" style={{ fontSize: '0.72rem' }}>ซ้อนหน้า-หลัง (%)</span>
              <input
                type="number" min="0" max="95" step="5" className="donaus-input"
                value={frontOverlap} onChange={(e) => setFrontOverlap(e.target.value)}
              />
              <div className="field-hint">คุมระยะกดชัตเตอร์</div>
            </div>
          </div>

          {survey.usable ? (
            <div className="stat-rows" style={{ marginTop: 10 }}>
              <Row label="ความสูงที่ใช้คำนวณ" value={`${Number(cruiseAlt) || 0} ม.`} />
              <Row label="ภาพครอบคลุมพื้นที่" value={`${survey.footprintW.toFixed(0)} × ${survey.footprintH.toFixed(0)} ม.`} />
              <Row label="ระยะห่างแนวบิน" value={`${survey.lineSpacing.toFixed(1)} ม.`} highlight />
              <Row label="ระยะกดชัตเตอร์" value={`${survey.triggerDistance.toFixed(1)} ม.`} />
              <Row label="ความละเอียดที่ได้ (GSD)" value={`${survey.gsd.toFixed(2)} ซม./พิกเซล`} highlight />
            </div>
          ) : (
            <div className="field-hint" style={{ marginTop: 8 }}>
              ตั้งความสูงในแผง &quot;ความสูงการบิน&quot; ก่อน จึงจะคำนวณระยะห่างแนวบินได้
            </div>
          )}

          <label className="check-row" style={{ marginTop: 10, marginBottom: 0 }}>
            <input type="checkbox" checked={camTrigger} onChange={(e) => setCamTrigger(e.target.checked)} />
            <span>
              สั่งกล้องถ่ายอัตโนมัติตามระยะ
              <div className="field-hint">
                ใส่คำสั่ง DO_SET_CAM_TRIGG_DIST ในภารกิจ และปิดกล้องให้เองก่อนบินกลับฐาน
              </div>
            </span>
          </label>
        </div>
      ) : (
        <div style={{ marginBottom: '16px' }}>
          <span className="form-label" style={{ fontSize: '0.75rem' }}>ระยะห่างแนวบิน (ม.)</span>
          <input
            type="number" min="0.5" step="any" className="donaus-input"
            value={sweepSpacing} onChange={(e) => setSweepSpacing(e.target.value)}
          />
          <div className="field-hint">
            ระยะระหว่างแนวบินขนานแต่ละแนว — งานถ่ายภาพให้เปิดโหมดสำรวจแทน จะได้ค่าที่ต่อภาพติดจริง
          </div>
        </div>
      )}

      {/* ---- ปัดหัวมุม ---- */}
      <div style={{ marginBottom: '16px' }}>
        <label className="check-row">
          <input type="checkbox" checked={smoothCorners} onChange={(e) => setSmoothCorners(e.target.checked)} />
          <span>
            ปัดหัวมุมให้บินผ่านต่อเนื่อง
            <div className="field-hint">
              ที่ปลายแถวมีมุมฉากสองมุมติดกัน โดรนจะ<b>ชะลอจนเกือบหยุดทั้งสองมุม</b>
              {' '}ทำให้เสียเวลาและกินแบตมากกว่าที่ควร
              <br />ตัวเลือกนี้ปัดหัวมุมให้มน <b>แนวบินกับลำดับการบินเหมือนเดิมทุกอย่าง</b>
              {' '}ส่วนโค้งกินเข้าด้านในเท่านั้น ไม่ล้ำออกนอกขอบเขต
            </div>
          </span>
        </label>
        {smoothCorners && (
          <>
            <div className="field-row" style={{ marginTop: 8 }}>
              <div style={{ flex: 1 }}>
                <span className="form-label" style={{ fontSize: '0.68rem' }}>รัศมีที่ใช้ปัดมุม (ม.)</span>
                <input
                  type="number" min="1" step="1" className="donaus-input"
                  value={cornerRadius} onChange={(e) => setCornerRadius(e.target.value)}
                />
              </div>
              <div style={{ flex: 1 }}>
                <span className="form-label" style={{ fontSize: '0.68rem' }}>รัศมีต่ำสุดที่ยอมปัด (ม.)</span>
                <input
                  type="number" min="0.5" step="0.5" className="donaus-input"
                  value={cornerMinRadius} onChange={(e) => setCornerMinRadius(e.target.value)}
                />
              </div>
            </div>
            <div className="field-hint" style={{ marginTop: 4 }}>
              หัวมุมที่แคบเกินจะถูกปัดด้วยรัศมีที่เล็กลงเท่าที่ที่ว่างมีให้ แต่ไม่ต่ำกว่าค่าขวา
              {' '}— รัศมีควรเกินสองเท่าของ WPNAV_RADIUS ไม่งั้นบอร์ดจะข้ามจุดบนส่วนโค้งทิ้งหมด
            </div>
            {cornerTurns && (
              <div style={{ fontSize: '0.66rem', marginTop: 6, lineHeight: 1.6 }}>
                <span style={{ color: 'var(--accent-green)' }}>ปัดให้แล้ว {cornerTurns.rounded} มุม</span>
                {cornerTurns.skipped > 0 && (
                  <span style={{ color: 'var(--accent-yellow)' }}>{' · '}เหลือ {cornerTurns.skipped} มุมที่ปัดไม่ได้</span>
                )}
                <div style={{ color: 'var(--text-secondary)' }}>
                  มุมที่ชันที่สุดหลังปัด {cornerTurns.maxTurnDeg.toFixed(0)}°
                </div>
                {uploadPlan.sharpTurns != null && (
                  <div style={{ color: uploadPlan.sharpTurns > 0 ? 'var(--accent-yellow)' : 'var(--accent-green)' }}>
                    {uploadPlan.sharpTurns > 0
                      ? `บนเส้นทางที่จะส่งขึ้นโดรนจริง ยังเหลือมุมที่ต้องเกือบหยุด ${uploadPlan.sharpTurns} จุด`
                      : 'บนเส้นทางที่จะส่งขึ้นโดรนจริง ไม่เหลือมุมที่ต้องหยุดเลย'}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ---- เขตห้ามบิน ---- */}
      <div style={{ marginBottom: '16px' }}>
        <span className="form-label" style={{ fontSize: '0.75rem' }}>ระยะเผื่อรอบเขตห้ามบิน (ม.)</span>
        <input
          type="number" min="0" step="0.5" className="donaus-input"
          value={obstacleClearance} onChange={(e) => setObstacleClearance(e.target.value)}
        />
        <div className="field-hint">
          เส้นทางคุมได้แค่<b>จุด GPS กลางลำ</b> ไม่ได้คุมปลายใบพัด
          {' '}ระยะเผื่อจึงต้องกว้างกว่ารัศมีตัวโดรน บวกความคลาดเคลื่อนของตำแหน่งและการดริฟต์ตามลม
          {' '}— ถ้าใช้ GPS ธรรมดา (ไม่ใช่ RTK) ให้เผื่ออย่างน้อย 5 ม.
        </div>
      </div>

      {/* ---- องศาการกวาด ---- */}
      <div className="inset-box" style={{ marginBottom: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
          <span className="form-label" style={{ fontSize: '0.75rem', margin: 0 }}>เอียงองศาแนวบิน</span>
          <span style={{ color: 'var(--accent-primary)', fontSize: '0.85rem', fontWeight: 700 }}>{sweepAngle}°</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            className="donaus-btn"
            style={{ padding: '2px 8px', minWidth: '28px', fontSize: '1rem' }}
            onClick={() => setSweepAngle(Math.max(0, sweepAngle - 1))}
          >
            -
          </button>
          <input
            type="range" min="0" max="180" step="1" value={sweepAngle}
            onChange={(e) => setSweepAngle(Number(e.target.value))}
            style={{ width: '100%', cursor: 'pointer' }}
          />
          <button
            className="donaus-btn"
            style={{ padding: '2px 8px', minWidth: '28px', fontSize: '1rem' }}
            onClick={() => setSweepAngle(Math.min(180, sweepAngle + 1))}
          >
            +
          </button>
        </div>
        <div className="field-hint" style={{ marginTop: 6 }}>
          วางแนวบินขนานกับด้านที่ยาวที่สุดของแปลง จะได้จำนวนจุดกลับหัวแถวน้อยที่สุด
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
        <button className="donaus-btn" style={{ flex: 1, padding: '10px 8px' }} onClick={onClear}>
          <Trash2 size={18} /> ล้าง
        </button>
        <button className="donaus-btn primary" style={{ flex: 2, padding: '10px 8px' }} onClick={onGenerate}>
          <MapIcon size={18} /> คำนวณเส้นทางบิน
        </button>
      </div>

      <button className="donaus-btn outline" style={{ width: '100%', padding: '10px 8px' }} onClick={onOpenMissionManager}>
        💾 จัดการแผนบิน (Missions)
      </button>
    </CollapsibleSection>
  );
}

const Row = ({ label, value, highlight }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className={`val ${highlight ? 'is-accent' : ''}`}>{value}</span>
  </div>
);

export default PathSettingsSection;
