// ==========================================
// หน้า "ลาดตระเวน" — บินเส้นทางเดิมซ้ำตามตารางเวลา
// ==========================================
//
// ต่างจากอีกสองหน้ายังไง
// --------------------
//   วางแผนการบิน  วาดพื้นที่ -> ระบบคำนวณเส้นทางกวาดให้ -> บินครั้งเดียว
//   ส่งของ        ปักปลายทางหลายจุด -> แต่ละจุดปล่อยของ -> บินครั้งเดียว
//   ลาดตระเวน     วาดเส้นทางเอง -> บิน "เส้นเดิม" ซ้ำตามเวลาที่ตั้งไว้
//
// ของที่หน้านี้มีแล้วอีกสองหน้าไม่มีคือ "ตารางเวลา"  ส่วนการสร้างภารกิจกับ
// การส่งขึ้นบอร์ดใช้กลไกเดียวกับหน้าวางแผนการบินทั้งหมด (โปรโตคอลแบบ
// Mission Planner · ด่านความสูง · เส้นทางกลับฐาน)
//
// ---- เรื่องที่ต้องพูดให้ชัด: ระบบนี้ไม่ปล่อยโดรนเอง ----
//
// ตารางเวลาในหน้านี้ทำหน้าที่ "เตือนว่าถึงรอบแล้ว" และเตรียมภารกิจไว้ให้
// ไม่ได้สั่งติดอาวุธแล้วปล่อยโดรนขึ้นเองตามเวลา
//
// เหตุผลไม่ใช่เรื่องเทคนิค — ระบบมีคำสั่ง arm กับ set mode อยู่แล้ว ทำได้
// ถ้าจะทำ  แต่การให้โดรนติดอาวุธแล้วบินขึ้นเองโดยไม่มีคนอยู่ตรงนั้น
// ขัดกับกฎการบินโดรนของ CAAT ที่บังคับให้ผู้ควบคุมมองเห็นตัวอากาศยาน
// ตลอดเวลา และถ้ามีอะไรผิดพลาดตอนยกตัวขึ้นก็ไม่มีใครคว้ารีโมตได้ทัน
//
// คนต้องเป็นคนกดปล่อยเสมอ ระบบแค่บอกว่าถึงเวลาแล้วและเตรียมของไว้ให้พร้อม
import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, Polyline } from 'react-leaflet';
import {
  AlertTriangle, CheckCircle, CornerUpLeft, Home, Info, MapPin, Move,
  Radar, Route, Send, Trash2,
} from 'lucide-react';

import { DEFAULT_CENTER, DRONE_DEFAULTS, MAX_MISSION_ITEMS } from '../config';
import * as api from '../lib/api';
import { applyOffset, removeOffset } from '../lib/geo';
import { formatDuration, batteryCheck } from '../lib/missionTime';
import { formatHm } from '../lib/patrol';

import { dotIcon, stationIcon, getSimDroneIcon } from '../components/map/icons';
import {
  MapEvents, MapInvalidator, MapMouseTracker, CenterMapButton,
} from '../components/map/MapControls';
import { MissionPath, DroneMarker, SatelliteTiles } from '../components/map/layers';
import { DrawGuides } from '../components/map/DrawGuides';
import WorkArea from '../components/layout/WorkArea';
import CollapsibleSection from '../components/common/CollapsibleSection';
import PatrolRouteSection from '../components/patrol/PatrolRouteSection';
import PatrolScheduleSection from '../components/patrol/PatrolScheduleSection';
import ReturnPathSection from '../components/planner/ReturnPathSection';
import { SimulationSection } from '../components/planner/MissionInfoSection';
import { usePatrolPlan } from '../hooks/usePatrolPlan';
import { useSimulation } from '../hooks/useSimulation';
import { SIM_PHASES } from '../lib/simRoute';
import { useShapeDrawing } from '../hooks/useShapeDrawing';
import { SHARP_TURN_DEG } from '../hooks/useMissionPlan';

/** เครื่องมือของหน้านี้ — ไม่มีงานวาดพื้นที่ เพราะเส้นที่วาดคือเส้นที่บิน */
const TOOLS = [
  { id: 'pan', label: 'เลื่อนแผนที่', icon: Move, lock: false },
  { id: 'line', label: 'เส้นทางลาดตระเวน', icon: Route, lock: true },
  { id: 'edit', label: 'แก้ไข', icon: MapPin, lock: false },
  { id: 'return', label: 'ทางกลับฐาน', icon: CornerUpLeft, lock: true },
  { id: 'station', label: 'จุดลงจอด', icon: Home, lock: true },
];

export function PatrolPage({
  telemetry, pixhawkConnected, mapOffset, board, profile,
}) {
  const currentOffset = mapOffset;

  /** HOME ตัวเดียวกับที่ใช้ตอนอัปโหลดจริง */
  const homeLL = useMemo(() => {
    if (telemetry.home?.lat) return [telemetry.home.lat, telemetry.home.lng];
    if (telemetry.lat && telemetry.lng) return [telemetry.lat, telemetry.lng];
    return null;
  }, [telemetry.home?.lat, telemetry.home?.lng, telemetry.lat, telemetry.lng]);

  const plan = usePatrolPlan({
    home: homeLL,
    homeAlt: telemetry.home?.alt ?? 0,
    params: board?.params,
    profile,
  });

  // เครื่องมือวาดชุดเดียวกับหน้าวางแผน — ได้ป้ายบอกระยะกับการลากแก้จุดมาฟรี
  const draw = useShapeDrawing(plan);

  const sim = useSimulation(plan.simRoute, plan.simGround);

  const [cursorPos, setCursorPos] = useState(null);
  const [isUploading, setIsUploading] = useState(false);

  /*
    นาฬิกาของหน้านี้

    เดินทุก 15 วินาทีก็พอ เพราะสิ่งที่ต้องอัปเดตคือ "อีกกี่นาทีถึงรอบต่อไป"
    ซึ่งแสดงเป็นนาที  เดินทุกวินาทีจะ re-render ทั้งหน้าพร้อมแผนที่ 60 ครั้ง
    ต่อนาทีโดยไม่ได้อะไรเพิ่ม และทำให้การลากหมุดบนแผนที่สะดุด
  */
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  const next = plan.nextRun(now);
  const dueNow = next != null && next.minutesAway < 1;

  /** HOME ที่ใช้ทั้งตอนอัปโหลดและตอนจำลอง — ต้องเป็นตัวเดียวกัน */
  const resolveHome = () => (homeLL
    ? { lat: homeLL[0], lng: homeLL[1], alt: telemetry.home?.alt ?? 0 }
    : null);

  /*
    ภารกิจที่จะอัปโหลดต้องใช้ HOME ตัวเดียวกับที่การจำลองใช้

    ของเดิมส่งแต่ telemetry.home ส่วน hook ใช้ homeLL ซึ่งถอยไปใช้ตำแหน่ง
    โดรนปัจจุบันได้ด้วย  ถ้าต่อบอร์ดแล้วแต่ HOME ยังไม่ถูกตั้ง สองอย่างนี้
    จะเป็นคนละจุด — จุดบินขึ้นกับจุดที่ RTL พากลับในจอจึงไม่ตรงกับของจริง
  */
  const items = useMemo(
    () => plan.buildItems(resolveHome()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan.buildItems, homeLL, telemetry.home?.alt]
  );

  const batt = batteryCheck(
    plan.est.seconds, DRONE_DEFAULTS.flightTimeMin, DRONE_DEFAULTS.reservePercent
  );

  const pickTool = (mode) => {
    const t = TOOLS.find((x) => x.id === mode);
    draw.setSelectedShape(null);
    draw.setToolMode((cur) => (cur === mode ? 'pan' : mode));
    draw.setIsMapLocked(t ? t.lock : false);
  };

  // ---- หมุดบนเส้นทาง ----
  const updatePoint = (idx, e) => {
    const real = removeOffset(e.target.getLatLng(), currentOffset);
    const next2 = [...plan.savedLine];
    next2[idx] = [real.lat, real.lng];
    plan.setSavedLine(next2);
  };
  const deletePoint = (idx) => plan.setSavedLine(plan.savedLine.filter((_, i) => i !== idx));

  // ---- อัปโหลด (กลไกเดียวกับหน้าวางแผนการบิน) ----
  const handleUpload = async () => {
    if (!pixhawkConnected) return alert('กรุณาเชื่อมต่อบอร์ดก่อน!');
    if (plan.savedLine.length < 2) return alert('ต้องมีจุดตรวจอย่างน้อย 2 จุด — วาดเส้นทางก่อน');

    const alt = Number(plan.cruiseAlt);
    if (alt < DRONE_DEFAULTS.minAlt || alt > 90) {
      const ok = window.confirm(
        'อันตราย: ความสูงของภารกิจไม่ปลอดภัย\n\n'
        + `ความสูงลาดตระเวน ${alt} ม.\n\n`
        + 'ยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    if (plan.returnCheck.errors.length > 0) {
      const ok = window.confirm(
        'เส้นทางกลับฐานยังไม่พร้อม\n\n'
        + plan.returnCheck.errors.join('\n')
        + '\n\nยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    if (items.length > MAX_MISSION_ITEMS) {
      return alert(
        `ไม่สามารถอัปโหลดได้: จำนวนรายการ ${items.length} เกินหน่วยความจำของบอร์ด (${MAX_MISSION_ITEMS})\n\n`
        + 'วิธีแก้: ลดจำนวนจุดตรวจบนเส้นทาง'
      );
    }

    setIsUploading(true);
    try {
      const data = await api.uploadMission(items, {
        // ผู้ใช้ผ่านด่านความสูงฝั่งหน้าเว็บมาแล้ว บอกฝั่งเซิร์ฟเวอร์ไม่ให้ถามซ้ำ
        allowUnsafeAlt: alt < DRONE_DEFAULTS.minAlt || alt > 90,
      });
      if (data.status !== 'success') {
        alert('คำสั่งอัปโหลดล้มเหลว: ' + data.message);
        return;
      }
      await api
        .saveActiveWaypoint({
          name: 'active',
          savedLine: plan.savedLine,
          generatedWaypoints: plan.savedLine,
          returnPath: plan.returnPath,
          stationPoint: plan.stationPoint,
          patrol: plan.payload(),
        })
        .catch((e) => console.error('Failed to save active waypoint', e));
      alert(`ส่งภารกิจลาดตระเวนขึ้นโดรนเรียบร้อย — ${plan.savedLine.length} จุดตรวจ`);
    } catch (e) {
      alert('ไม่สามารถเชื่อมต่อ Backend ได้: ' + e.message);
    } finally {
      setIsUploading(false);
    }
  };

  const draftPreview = useMemo(() => {
    if (!draw.isDrawing) return null;
    return draw.previewPoint ? [...draw.draftPoints, draw.previewPoint] : draw.draftPoints;
  }, [draw.isDrawing, draw.draftPoints, draw.previewPoint]);

  // ---- เลเยอร์บนแผนที่ ----
  const mapLayers = (
    <>
      <SatelliteTiles />
      <MapInvalidator />
      <MapEvents
        toolMode={draw.toolMode}
        isMapLocked={draw.isMapLocked}
        onMapMove={draw.handleMapMove}
        onMapClick={draw.handleMapClick}
        currentOffset={currentOffset}
      />
      <MapMouseTracker setCursorPos={setCursorPos} />
      <CenterMapButton
        lat={applyOffset([telemetry.lat, telemetry.lng], currentOffset)[0]}
        lng={applyOffset([telemetry.lat, telemetry.lng], currentOffset)[1]}
      />
      <DroneMarker telemetry={telemetry} currentOffset={currentOffset} />

      {/* เส้นทางลาดตระเวน — ลากหมุดแก้ตำแหน่งได้ คลิกขวาลบ */}
      {plan.savedLine.length > 0 && (
        <MissionPath
          waypoints={plan.savedLine}
          currentOffset={currentOffset}
          weight={4}
          draggable
          onDrag={updatePoint}
          onDelete={deletePoint}
          altitudes={plan.savedLine.map(() => Number(plan.cruiseAlt) || 0)}
          minAlt={DRONE_DEFAULTS.minAlt}
          markerLimit={220}
        />
      )}

      {/* ขาแรกของเส้นทางกลับ ต่อจากจุดตรวจสุดท้าย */}
      {plan.missionEnd && plan.returnPath.length > 0 && (
        <Polyline
          positions={applyOffset([plan.missionEnd, plan.returnPath[0]], currentOffset)}
          color="#4ade80" weight={3} dashArray="10, 6" opacity={0.75} interactive={false}
        />
      )}
      {plan.returnPath.length > 1 && (
        <Polyline
          positions={applyOffset(plan.returnPath, currentOffset)}
          color="#4ade80" weight={3} dashArray="10, 6" interactive={false}
        />
      )}
      {plan.returnPath.map((pt, i) => (
        <Marker
          key={`ret-${i}`}
          position={applyOffset(pt, currentOffset)}
          icon={dotIcon('#4ade80', 10, '#14532d')}
        />
      ))}
      {plan.stationPoint && plan.returnPath.length > 0 && (
        <Polyline
          positions={applyOffset(
            [plan.returnPath[plan.returnPath.length - 1], plan.stationPoint], currentOffset
          )}
          color="#4ade80" weight={2} dashArray="3, 6" interactive={false}
        />
      )}
      {plan.stationPoint && (
        <Marker
          position={applyOffset(plan.stationPoint, currentOffset)}
          icon={stationIcon()}
          zIndexOffset={500}
        />
      )}


      {/* เส้นทางที่การจำลองใช้จริง — เห็นเฉพาะตอนกำลังจำลอง */}
      {sim.simPosition && plan.simRoute.length > 1 && (
        <Polyline
          positions={applyOffset(plan.simRoute.map((n) => [n.lat, n.lng]), currentOffset)}
          color="#ffffff"
          weight={1.5}
          opacity={0.45}
          dashArray="2, 6"
          interactive={false}
        />
      )}

      {/* โดรนจำลอง — สีและป้ายบอกช่วงของภารกิจ */}
      {sim.simPosition && (
        <Marker
          position={applyOffset(sim.simPosition, currentOffset)}
          icon={getSimDroneIcon(
            sim.simHeading,
            `${(SIM_PHASES[sim.simPhase] || {}).label || 'SIM'} · ${sim.simAltAgl.toFixed(0)} ม.`,
            (SIM_PHASES[sim.simPhase] || {}).color || '#2563eb'
          )}
          zIndexOffset={9999}
        />
      )}

      {/* ระหว่างวาด */}
      {draw.isDrawing && (
        <>
          {draw.draftPoints.map((pt, idx) => (
            <Marker
              key={`draft-${idx}`}
              position={applyOffset(pt, currentOffset)}
              icon={dotIcon('#ffffff', 12, '#334155')}
            />
          ))}
          <DrawGuides
            points={draw.draftPoints}
            preview={draw.previewPoint}
            currentOffset={currentOffset}
            turnLimitDeg={SHARP_TURN_DEG}
          />
          {draftPreview?.length > 0 && (
            <Polyline
              positions={applyOffset(
                draw.toolMode === 'return' && plan.missionEnd
                  ? [plan.missionEnd, ...draftPreview]
                  : draftPreview,
                currentOffset
              )}
              color={draw.toolMode === 'return' ? '#4ade80' : '#22c55e'}
              dashArray="5, 10"
              weight={3}
            />
          )}
        </>
      )}
    </>
  );

  const mapContent = (
    <>
      <div className="maptool">
        <div className="maptool-bar">
          {TOOLS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`maptool-btn${draw.toolMode === id ? ' is-on' : ''}`}
              onClick={() => pickTool(id)}
              title={label}
            >
              <Icon size={13} />
              <span className="maptool-label">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="coord-bar">
        <MapPin size={12} color="var(--accent-primary)" />
        <div className="coord-text">
          {cursorPos ? `${cursorPos.lat.toFixed(6)}, ${cursorPos.lng.toFixed(6)}` : '---, ---'}
        </div>
      </div>

      <MapContainer
        key="patrol-map"
        center={DEFAULT_CENTER}
        zoom={18}
        style={{ width: '100%', height: '100%' }}
        zoomControl={false}
      >
        {mapLayers}
      </MapContainer>
    </>
  );

  const panelFooter = draw.isDrawing ? (
    <>
      <button className="donaus-btn primary block lg" onClick={draw.finishDrawing}>
        <CheckCircle size={18} /> ยืนยัน / จบการวาด
      </button>
      <button className="donaus-btn danger-soft block" onClick={draw.cancelDraft}>
        <Trash2 size={16} /> ยกเลิกการวาด
      </button>
    </>
  ) : null;

  return (
    <WorkArea
      map={mapContent}
      title="ลาดตระเวน"
      icon={<Radar size={15} />}
      summary={plan.savedLine.length > 0
        ? `${plan.savedLine.length} จุด · ทุก ${plan.schedule.interval || '—'} นาที`
        : 'ยังไม่ได้วาดเส้นทาง'}
      footer={panelFooter}
      storageKey="panel.patrol"
    >
      {/* ---- ถึงรอบแล้ว ---- */}
      {dueNow && plan.savedLine.length > 1 && (
        <div className="alert-box ok" style={{ marginBottom: 'var(--sp-3)' }}>
          <Info size={14} />
          <span>
            <b>ถึงเวลาออกลาดตระเวนแล้ว</b> — ส่งภารกิจขึ้นโดรน แล้วสลับโหมดเป็น AUTO
            เพื่อเริ่มบิน
          </span>
        </div>
      )}

      <div className="panel-group-label">ขั้นตอนการตั้งค่า</div>

      <PatrolRouteSection
        plan={plan}
        toolMode={draw.toolMode}
        onPickTool={pickTool}
        step="1"
      />

      <PatrolScheduleSection plan={plan} now={now} step="2" />

      <ReturnPathSection
        plan={plan}
        toolMode={draw.toolMode}
        onPickTool={pickTool}
        step="3"
        fallbackEnd="rtl"
      />

      {/* ---- ส่งขึ้นโดรน ---- */}
      <CollapsibleSection
        id="patrolupload"
        title="ส่งขึ้นโดรน"
        icon={<Send size={15} />}
        step="4"
        accent="var(--accent-green)"
        summary={`${items.length} รายการ`}
        defaultOpen
      >
        <div className="stat-rows">
          <Row label="จุดตรวจ" value={`${plan.savedLine.length} จุด`} />
          <Row label="รายการที่จะส่งขึ้นบอร์ด" value={`${items.length} / ${MAX_MISSION_ITEMS}`} />
          {plan.est.seconds > 0 && <Row label="เวลาบินหนึ่งรอบ" value={formatDuration(plan.est.seconds)} />}
        </div>

        {plan.est.seconds > 0 && (
          <div className={`alert-box ${batt.fits ? 'info' : 'danger'}`} style={{ marginTop: 'var(--sp-3)' }}>
            {batt.fits ? <Info size={14} /> : <AlertTriangle size={14} />}
            <span>
              {batt.fits
                ? `หนึ่งรอบใช้แบตราว ${batt.usedPercent}% ของหนึ่งก้อน — เปลี่ยนแบตได้ระหว่างรอบ`
                : `หนึ่งรอบใช้เวลา ${formatDuration(plan.est.seconds)} เกินเวลาบินที่ใช้ได้จริง `
                  + `(${formatDuration(batt.usableSeconds)}) — ต้องลดจุดตรวจหรือย่นเส้นทาง`}
            </span>
          </div>
        )}

        <button
          className="donaus-btn success block lg"
          style={{ marginTop: 'var(--sp-3)' }}
          onClick={handleUpload}
          disabled={isUploading || !pixhawkConnected || plan.savedLine.length < 2}
        >
          <Send size={18} />
          {isUploading ? 'กำลังส่งข้อมูล...' : `ส่งขึ้นโดรน (${plan.savedLine.length} จุดตรวจ)`}
        </button>

        {plan.savedLine.length < 2 && (
          <div className="field-hint" style={{ textAlign: 'center', marginTop: 'var(--sp-2)' }}>
            ต้องมีจุดตรวจอย่างน้อย 2 จุด — วาดเส้นทางในขั้นที่ 1 ก่อน
          </div>
        )}
        {plan.savedLine.length >= 2 && !pixhawkConnected && (
          <div className="field-hint" style={{ textAlign: 'center', marginTop: 'var(--sp-2)' }}>
            ยังไม่ได้เชื่อมต่อบอร์ด — กดปุ่มสถานะมุมขวาบน
          </div>
        )}

        {/*
          บอกให้ชัดว่าระบบไม่ปล่อยโดรนเอง

          คนที่ตั้งตารางเวลาไว้มีสิทธิ์เข้าใจว่าพอถึงเวลาแล้วโดรนจะบินเอง
          ถ้าเข้าใจผิดแล้วไม่มีใครอยู่หน้างาน ผลคือไม่มีการลาดตระเวนเกิดขึ้นเลย
          ทั้งที่คิดว่ามี — ซึ่งแย่กว่าไม่ได้ตั้งตารางไว้ตั้งแต่แรก
        */}
        <div className="alert-box warn" style={{ marginTop: 'var(--sp-3)' }}>
          <AlertTriangle size={14} />
          <span>
            ระบบ<b>ไม่ปล่อยโดรนเอง</b>เมื่อถึงเวลา — ตารางเวลาทำหน้าที่เตือนว่าถึงรอบแล้ว
            เท่านั้น  ทุกรอบต้องมีคนกดส่งภารกิจและสลับโหมดเป็น AUTO เอง
            ตามกฎการบินโดรนที่ผู้ควบคุมต้องมองเห็นตัวอากาศยานตลอดเวลา
          </span>
        </div>
      </CollapsibleSection>

      {plan.savedLine.length > 1 && (
        <SimulationSection sim={sim} route={plan.simRoute} altFrameId={plan.altFrameId} />
      )}

      {plan.savedLine.length === 0 && (
        <div className="panel-card">
          <div className="card-title">
            <Radar size={14} /> ใช้หน้านี้ทำอะไร
          </div>
          <p className="field-hint" style={{ marginTop: 0, marginBottom: 0 }}>
            วาดเส้นทางที่ต้องการให้โดรนบินตรวจซ้ำ ๆ แล้วตั้งว่าจะออกลาดตระเวน
            ช่วงเวลาไหนของวันและทุกกี่นาที  ระบบจะคำนวณให้ว่าวันหนึ่งได้กี่รอบ
            ต้องเปลี่ยนแบตกี่ก้อน และรอบต่อไปออกกี่โมง
          </p>
        </div>
      )}
    </WorkArea>
  );
}

const Row = ({ label, value }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className="val">{value}</span>
  </div>
);

export default PatrolPage;
