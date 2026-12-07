// ==========================================
// ส่งภารกิจขึ้นโดรน + นำเข้า/ส่งออกไฟล์แบบ Mission Planner
// ==========================================
//
// โหมดเข้ากันได้กับ Mission Planner ทำสี่อย่าง
//   1. ลดหมุดที่ส่งให้โดรนให้เหลือเฉพาะจุดหักเลี้ยวจริง (เหมือน Survey/Grid ของ MP)
//   2. บังคับระยะขาขั้นต่ำไม่ให้จุดถี่กว่า WPNAV_RADIUS
//   3. สร้างภารกิจด้วย frame/command ชุดเดียวกับที่ MP สร้างให้ ArduCopter
//   4. ตั้งค่า WPNAV_RADIUS ให้บอร์ดหลังอัปโหลด เหมือนที่ MP ทำใน saveWPs()
import React from 'react';
import { Navigation, FileDown, FileUp, Send, Download, ShieldAlert } from 'lucide-react';
import CollapsibleSection from '../common/CollapsibleSection';

const NumField = ({ label, hint, value, onChange, step = 'any', min = 0 }) => (
  <div style={{ flex: 1 }}>
    <span className="form-label" style={{ fontSize: '0.72rem', marginBottom: 2 }}>{label}</span>
    <input type="number" min={min} step={step} className="donaus-input" value={value} onChange={(e) => onChange(e.target.value)} />
    {hint && <div className="field-hint">{hint}</div>}
  </div>
);

export function MissionPlannerSection({
  plan,
  rawCount,
  onUpload,
  onDownload,
  onUseDownloaded,
  onExportWaypoints,
  onExportMission,
  onImportFile,
  isUploading,
  altBlocked = false,
  isDownloading,
  pixhawkConnected,
  downloadedCount = 0,
}) {
  const {
    mpCompat, setMpCompat,
    simplifyTolerance, setSimplifyTolerance,
    minLegLength, setMinLegLength,
    missionSpeed, setMissionSpeed,
    uploadPlan,
    vehicleWpRadius, effectiveWpRadius,
    writeWpRadius, setWriteWpRadius,
    wpRadiusOverride, setWpRadiusOverride,
  } = plan;

  const sent = uploadPlan.points.length;

  return (
    <CollapsibleSection
      id="mp"
      title="ส่งภารกิจขึ้นโดรน"
      icon={<Navigation size={15} />}
      accent="var(--accent-blue)"
      summary={mpCompat ? `ลดจุดแล้ว → ${sent} จุด` : 'ส่งทุกจุด'}
      defaultOpen
    >
      <label className="check-row">
        <input type="checkbox" checked={mpCompat} onChange={(e) => setMpCompat(e.target.checked)} />
        <span>
          ส่งภารกิจแบบเดียวกับ Mission Planner
          <div className="field-hint">
            ลดหมุดให้เหลือเฉพาะจุดเลี้ยว — จุดถี่เกินไปทำให้บอร์ดข้ามจุดแล้วบินคนละเส้นกับที่วางไว้
          </div>
        </span>
      </label>

      {mpCompat && (
        <>
          <div className="field-row">
            <NumField
              label="ระยะขาสั้นสุด (ม.)"
              hint="ควร ≥ 3 เท่าของ WPNAV_RADIUS"
              value={minLegLength}
              onChange={setMinLegLength}
              step="0.5"
            />
            <NumField
              label="ค่าคลาดเคลื่อนสูงสุด (ม.)"
              hint="ยิ่งน้อยยิ่งเกาะเส้นเดิม"
              value={simplifyTolerance}
              onChange={setSimplifyTolerance}
              step="0.1"
            />
          </div>

          <div className="field-row">
            <NumField
              label="ความเร็วภารกิจ (ม./วิ)"
              hint="ว่าง = ใช้ WPNAV_SPEED ในบอร์ด"
              value={missionSpeed}
              onChange={setMissionSpeed}
              step="0.5"
            />
            <div style={{ flex: 1 }}>
              <span className="form-label" style={{ fontSize: '0.72rem', marginBottom: 2 }}>
                WPNAV_RADIUS ในบอร์ด
              </span>
              <div className="readout">
                {vehicleWpRadius != null ? `${vehicleWpRadius.toFixed(2)} ม.` : '— (ยังไม่ได้อ่าน)'}
              </div>
              <div className="field-hint">
                {vehicleWpRadius != null ? 'อ่านจากบอร์ดแล้ว (แปลงจาก ซม. ให้แล้ว)' : `ใช้ค่าอ้างอิง ${effectiveWpRadius} ม.`}
              </div>
            </div>
          </div>

          <label className="check-row">
            <input type="checkbox" checked={writeWpRadius} onChange={(e) => setWriteWpRadius(e.target.checked)} />
            <span>
              เขียน WPNAV_RADIUS ลงบอร์ดตอนอัปโหลด
              <div className="field-hint">
                ปิดไว้ = ไม่แตะค่าที่จูนไว้ · กรอกเป็น<b>เมตร</b> ระบบแปลงเป็นเซนติเมตรให้เอง
              </div>
            </span>
          </label>

          {writeWpRadius && (
            <input
              type="number"
              step="0.1"
              min="0"
              className="donaus-input"
              style={{ width: '100%', marginBottom: '12px' }}
              placeholder={`ค่าใหม่เป็นเมตร (ว่าง = ${effectiveWpRadius} ม.)`}
              value={wpRadiusOverride}
              onChange={(e) => setWpRadiusOverride(e.target.value)}
            />
          )}
        </>
      )}

      {/* สรุปผลการลดจุด */}
      <div className="stat-rows">
        <Row
          label="จุดบนแผนที่ (ก่อนลดจุด)"
          value={`${rawCount} จุด`}
          swatch={mpCompat && sent < rawCount ? '#94a3b8' : '#22c55e'}
        />
        <Row
          label="จุดที่ส่งให้โดรน"
          value={`${sent} จุด`}
          highlight={mpCompat && sent < rawCount}
          swatch="#22c55e"
        />
        {mpCompat && sent > 1 && (
          <>
            <Row label="ระยะขาสั้นสุด" value={`${uploadPlan.minLeg.toFixed(2)} ม.`} />
            <Row label="เส้นทางเบี่ยงสูงสุด" value={`${uploadPlan.maxError.toFixed(2)} ม.`} />
            {uploadPlan.restored > 0 && (
              <Row label="ใส่จุดคืนเพื่อเลี่ยงเขตห้ามบิน" value={`${uploadPlan.restored} จุด`} highlight />
            )}
          </>
        )}
      </div>

      {mpCompat && sent < rawCount && sent > 0 && (
        <div className="field-hint" style={{ marginTop: 0, marginBottom: 'var(--sp-3)' }}>
          บนแผนที่จะเห็นสองเส้น — <b style={{ color: '#22c55e' }}>เส้นเขียวทึบ</b> คือเส้นที่
          โดรนจะได้รับจริงและเป็นเส้นที่การจำลองเดินตาม ส่วน
          {' '}<b style={{ color: '#94a3b8' }}>จุดเทาเส้นประ</b> คือเส้นก่อนลดจุด
          ไว้ลากแก้ตำแหน่ง
        </div>
      )}

      {uploadPlan.warnings.length > 0 && (
        <div className={`alert-box ${uploadPlan.crossings > 0 ? 'danger' : 'warn'}`} style={{ display: 'block' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, marginBottom: 6 }}>
            <ShieldAlert size={14} /> {uploadPlan.crossings > 0 ? 'อันตราย' : 'คำเตือน'}
          </div>
          {uploadPlan.warnings.map((w) => (
            <div key={w} style={{ fontSize: '0.72rem', marginBottom: 4, lineHeight: 1.6 }}>• {w}</div>
          ))}
        </div>
      )}

      {!pixhawkConnected && (
        <div className="alert-box warn" style={{ justifyContent: 'center' }}>
          ยังไม่ได้เชื่อมต่อบอร์ด — กดที่แถบสถานะมุมขวาบนเพื่อเชื่อมต่อ
        </div>
      )}

      <button
        className="donaus-btn primary"
        style={{ width: '100%', padding: '12px', marginBottom: '8px' }}
        onClick={onUpload}
        disabled={isUploading || !pixhawkConnected || sent === 0}
        title={sent === 0 ? 'ยังไม่มีเส้นทาง กรุณาคำนวณเส้นทางก่อน' : undefined}
      >
        <Send size={18} /> {isUploading ? 'กำลังส่งข้อมูล...' : 'ส่งภารกิจขึ้นโดรน (Upload)'}
      </button>

      {/*
        บอกเหตุผลที่ปุ่มกดไม่ได้

        เดิมข้อความพวกนี้อยู่ที่แถบปุ่มซึ่งตรึงไว้ท้ายแผง พอเอาแถบนั้นออก
        (ปุ่มซ้ำกับที่มีอยู่แล้วในแผง) ก็ต้องย้ายมาอยู่ติดปุ่มจริง
        ไม่งั้นผู้ใช้เห็นปุ่มเทา ๆ แล้วเดาเองไม่ได้ว่าติดอะไร
      */}
      {sent === 0 && (
        <div className="field-hint" style={{ textAlign: 'center', marginTop: 0, marginBottom: 8 }}>
          ยังไม่มีเส้นทาง — วาดพื้นที่แล้วกด &ldquo;คำนวณเส้นทางบิน&rdquo; ในแผงตั้งค่าเส้นทางก่อน
        </div>
      )}
      {sent > 0 && pixhawkConnected && altBlocked && (
        <div
          className="field-hint"
          style={{ textAlign: 'center', marginTop: 0, marginBottom: 8, color: 'var(--accent-red)' }}
        >
          ความสูงยังไม่ปลอดภัย — กดส่งแล้วระบบจะให้ยืนยันอีกครั้ง
        </div>
      )}

      <button
        className="donaus-btn outline"
        style={{ width: '100%', padding: '12px', marginBottom: '8px' }}
        onClick={onDownload}
        disabled={isDownloading || !pixhawkConnected}
      >
        <Download size={18} /> {isDownloading ? 'กำลังดึงข้อมูล...' : 'ดึงภารกิจจากโดรน (Download)'}
      </button>

      {downloadedCount > 0 && (
        <button
          className="donaus-btn danger-soft"
          style={{ width: '100%', padding: '10px', marginBottom: '12px' }}
          onClick={onUseDownloaded}
        >
          นำเส้นทางจากโดรน ({downloadedCount} จุด) มาแก้ไขต่อ
        </button>
      )}

      <div className="section-divider">
        <div className="field-hint" style={{ marginBottom: '8px' }}>
          ไฟล์ที่ใช้ร่วมกับ Mission Planner ได้ 100%
        </div>
        <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
          <button className="donaus-btn" style={{ flex: 1, padding: '8px', fontSize: '0.78rem' }} onClick={onExportWaypoints}>
            <FileDown size={14} /> .waypoints
          </button>
          <button className="donaus-btn" style={{ flex: 1, padding: '8px', fontSize: '0.78rem' }} onClick={onExportMission}>
            <FileDown size={14} /> .mission
          </button>
        </div>
        <button
          className="donaus-btn outline"
          style={{ width: '100%', padding: '8px', fontSize: '0.78rem' }}
          onClick={() => document.getElementById('mp-file-import').click()}
        >
          <FileUp size={14} /> นำเข้าไฟล์ (.waypoints / .mission)
        </button>
        <input
          type="file"
          id="mp-file-import"
          accept=".waypoints,.txt,.mission"
          style={{ display: 'none' }}
          onChange={onImportFile}
        />
      </div>
    </CollapsibleSection>
  );
}

/**
 * @param {string} [swatch] สีของเส้นบนแผนที่ที่ตัวเลขแถวนี้พูดถึง
 *
 * ตัวเลขสองแถวนี้คือ "คนละเส้นบนแผนที่" ซึ่งเป็นจุดที่ทำให้สับสนมาที่สุด
 * (กดจำลองแล้วหมุดวิ่งไม่ตรงกับเส้นที่เห็นเด่นที่สุด)  จุดสีเล็ก ๆ หน้าแถว
 * ผูกตัวเลขเข้ากับเส้นให้เห็นทันทีโดยไม่ต้องอ่านคำอธิบาย
 */
const Row = ({ label, value, highlight, swatch }) => (
  <div className="stat-row">
    <span className="lbl" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {swatch && (
        <span
          aria-hidden="true"
          style={{
            width: 10, height: 10, borderRadius: '50%', flexShrink: 0,
            background: swatch, border: '1px solid rgba(21,24,28,0.6)',
          }}
        />
      )}
      {label}
    </span>
    <span className={`val ${highlight ? 'is-accent' : ''}`}>{value}</span>
  </div>
);

export default MissionPlannerSection;
