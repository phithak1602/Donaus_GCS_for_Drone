// ==========================================
// หน้า "ส่งของ" — ปักจุดปลายทาง แล้วสร้างภารกิจส่งของ
// ==========================================
//
// ต่างจากหน้า "วางแผนการบิน" ตรงไหน
// -------------------------------
// หน้าวางแผนทำงานกับ "พื้นที่": วาดรูป แล้วระบบคำนวณเส้นทางกวาดให้ทั่ว
// หน้านี้ทำงานกับ "ปลายทาง": คลิกตรงหน้าบ้านที่ต้องไปส่ง ทีละหลัง
//
// งานสองแบบนี้ต้องการเครื่องมือคนละชุดจนแยกหน้ากันดีกว่ายัดรวม — หน้านี้
// ไม่ต้องมีเครื่องมือวาดพื้นที่ ไม่ต้องมีองศาการกวาด ไม่ต้องมีการตั้งกล้อง
// แต่ต้องมีลิสต์ปลายทางที่จัดลำดับได้ ติ๊กว่าส่งแล้วได้ และตั้งค่ารายจุดได้
import React, { useMemo, useState } from 'react';
import { MapContainer, Marker, Polyline } from 'react-leaflet';
import {
  AlertTriangle, CornerUpLeft, Home, Info, MapPin, Move, Navigation,
  Package, Send, Trash2,
} from 'lucide-react';

import { DEFAULT_CENTER, MAX_MISSION_ITEMS } from '../config';
import * as api from '../lib/api';
import { applyOffset } from '../lib/geo';
import { formatApprox, formatDuration, batteryCheck } from '../lib/missionTime';
import { DRONE_DEFAULTS } from '../config';

import { dotIcon, stationIcon, deliveryIcon, getSimDroneIcon } from '../components/map/icons';
import {
  MapEvents, MapInvalidator, MapMouseTracker, MapWarper, CenterMapButton,
} from '../components/map/MapControls';
import { DroneMarker, SatelliteTiles } from '../components/map/layers';
import WorkArea from '../components/layout/WorkArea';
import CollapsibleSection from '../components/common/CollapsibleSection';
import StopListSection from '../components/delivery/StopListSection';
import ReleaseSection from '../components/delivery/ReleaseSection';
import ReturnPathSection from '../components/planner/ReturnPathSection';
import { SimulationSection } from '../components/planner/MissionInfoSection';
import { useDeliveryPlan } from '../hooks/useDeliveryPlan';
import { useSimulation } from '../hooks/useSimulation';
import { SIM_PHASES } from '../lib/simRoute';

/** เครื่องมือของหน้านี้ — น้อยกว่าหน้าวางแผนเพราะไม่มีงานวาดรูปทรง */
const TOOLS = [
  { id: 'pan', label: 'เลื่อนแผนที่', icon: Move },
  { id: 'stop', label: 'ปักจุดส่ง', icon: Package },
  { id: 'return', label: 'ทางกลับฐาน', icon: CornerUpLeft },
  { id: 'station', label: 'จุดลงจอด', icon: Home },
];

export function DeliveryPage({
  telemetry, pixhawkConnected, mapOffset, board, profile,
}) {
  const currentOffset = mapOffset;

  /**
   * ตำแหน่ง HOME ที่ใช้คิดระยะทางและเป็น seq 0
   * ลำดับเดียวกับหน้าวางแผน: HOME จริงจากบอร์ด -> ตำแหน่งโดรนปัจจุบัน
   */
  const homeLL = useMemo(() => {
    if (telemetry.home?.lat) return [telemetry.home.lat, telemetry.home.lng];
    if (telemetry.lat && telemetry.lng) return [telemetry.lat, telemetry.lng];
    return null;
  }, [telemetry.home?.lat, telemetry.home?.lng, telemetry.lat, telemetry.lng]);

  const delivery = useDeliveryPlan({
    home: homeLL,
    homeAlt: telemetry.home?.alt ?? 0,
    params: board?.params,
    profile,
  });

  const sim = useSimulation(delivery.simRoute, delivery.simGround);

  const [toolMode, setToolMode] = useState('pan');
  const [draftReturn, setDraftReturn] = useState([]);
  const [cursorPos, setCursorPos] = useState(null);
  const [warpTarget, setWarpTarget] = useState(null);
  const [isUploading, setIsUploading] = useState(false);

  const drawingReturn = toolMode === 'return';

  /**
   * คลิกบนแผนที่
   *
   * เครื่องมือแต่ละอันตีความคลิกต่างกัน  ปักจุดส่งกับปักสถานีจบในคลิกเดียว
   * ส่วนเส้นทางกลับต้องเก็บหลายคลิกแล้วกดยืนยัน จึงเก็บไว้ใน draftReturn ก่อน
   */
  const handleMapClick = (latlng) => {
    if (toolMode === 'stop') {
      delivery.addStop(latlng.lat, latlng.lng);
    } else if (toolMode === 'station') {
      delivery.setStationPoint([latlng.lat, latlng.lng]);
      setToolMode('pan');
    } else if (toolMode === 'return') {
      setDraftReturn((prev) => [...prev, [latlng.lat, latlng.lng]]);
    }
  };

  const finishReturn = () => {
    if (draftReturn.length > 0) delivery.setReturnPath(draftReturn);
    setDraftReturn([]);
    setToolMode('pan');
  };
  const cancelReturn = () => {
    setDraftReturn([]);
    setToolMode('pan');
  };

  const pickTool = (mode) => {
    // ออกจากโหมดวาดเส้นทางกลับโดยไม่ยืนยัน = ทิ้งของที่คลิกไว้
    // ถ้าเก็บไว้ค้าง พอกลับเข้าโหมดนั้นอีกครั้งจะมีจุดเก่าโผล่มาโดยไม่รู้ที่มา
    if (toolMode === 'return' && mode !== 'return') setDraftReturn([]);
    setToolMode((cur) => (cur === mode ? 'pan' : mode));
  };

  /*
    ภารกิจที่จะอัปโหลดต้องใช้ HOME ตัวเดียวกับที่การจำลองใช้

    ของเดิมส่งแต่ telemetry.home ส่วน hook ใช้ homeLL ซึ่งถอยไปใช้ตำแหน่ง
    โดรนปัจจุบันได้ด้วย  ถ้าต่อบอร์ดแล้วแต่ HOME ยังไม่ถูกตั้ง สองอย่างนี้
    จะเป็นคนละจุด — จุดบินขึ้นกับจุดที่ RTL พากลับในจอจึงไม่ตรงกับของจริง
  */
  const items = useMemo(
    () => delivery.buildItems(
      homeLL ? { lat: homeLL[0], lng: homeLL[1], alt: telemetry.home?.alt ?? 0 } : null
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [delivery.buildItems, homeLL, telemetry.home?.alt]
  );

  const batt = batteryCheck(
    delivery.est.seconds, DRONE_DEFAULTS.flightTimeMin, DRONE_DEFAULTS.reservePercent
  );

  // ---- อัปโหลด ----
  const handleUpload = async () => {
    if (!pixhawkConnected) return alert('กรุณาเชื่อมต่อบอร์ดก่อน!');
    if (delivery.pending.length === 0) return alert('ยังไม่มีจุดส่ง — ปักจุดบนแผนที่ก่อน');

    if (delivery.check.errors.length > 0) {
      return alert(
        'ยังอัปโหลดไม่ได้\n\n'
        + delivery.check.errors.map((e) => `· ${e}`).join('\n')
      );
    }

    /*
      แบตไม่พอเป็นด่านที่ต้องถามก่อน ไม่ใช่แค่โชว์ตัวเลข

      ภารกิจส่งของกินเวลาเกินคาดง่ายมาก เพราะเวลาที่ "อยู่ที่จุดส่ง" ไม่ได้
      สัมพันธ์กับระยะทางเลย  สิบจุดในหมู่บ้านเดียวอาจใช้เวลานานกว่าบินไป
      กลับสองกิโลเมตร และเป็นเวลาที่มองไม่เห็นจากแผนที่
    */
    if (!batt.fits) {
      const ok = window.confirm(
        'แบตเตอรี่อาจไม่พอ\n\n'
        + `ประมาณเวลาที่ใช้ ${formatDuration(delivery.est.seconds)} `
        + `(อยู่ที่จุดส่ง ${formatDuration(delivery.est.stopSeconds)})\n`
        + `เวลาที่ใช้ได้จริงหลังกันสำรอง ${DRONE_DEFAULTS.reservePercent}% `
        + `คือ ${formatDuration(batt.usableSeconds)}\n\n`
        + 'ทางแก้: ติ๊กจุดที่ยังไม่ต้องส่งรอบนี้เป็น "ส่งแล้ว" แล้วแบ่งบินสองรอบ\n\n'
        + 'ยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    if (delivery.returnCheck.errors.length > 0) {
      const ok = window.confirm(
        'เส้นทางกลับฐานยังไม่พร้อม\n\n'
        + delivery.returnCheck.errors.join('\n')
        + '\n\nยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    if (delivery.check.warnings.length > 0) {
      const ok = window.confirm(
        'มีข้อควรระวัง\n\n'
        + delivery.check.warnings.map((w) => `· ${w}`).join('\n')
        + '\n\nยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    if (items.length > MAX_MISSION_ITEMS) {
      return alert(
        `ไม่สามารถอัปโหลดได้: จำนวนรายการ ${items.length} เกินหน่วยความจำของบอร์ด (${MAX_MISSION_ITEMS})\n\n`
        + 'วิธีแก้: แบ่งจุดส่งออกเป็นหลายรอบ โดยติ๊กจุดที่ยังไม่ส่งรอบนี้เป็น "ส่งแล้ว"'
      );
    }

    setIsUploading(true);
    try {
      /*
        ไม่ข้ามด่านความสูงฝั่งเซิร์ฟเวอร์แบบเหมารวม

        เคยส่ง allowUnsafeAlt: true ไว้ตายตัว ด้วยเหตุผลว่างานส่งของต้องบินต่ำ
        กว่างานทั่วไป  แต่ด่านฝั่งเซิร์ฟเวอร์ไม่ได้ห้ามบินต่ำ — มันห้ามเฉพาะ
        ความสูง <= 0 (สั่งบินลงพื้น) กับเกินเพดานกฎหมาย  ซึ่งความสูงปล่อยของ
        4-5 เมตรผ่านสบาย  การข้ามไว้ตายตัวจึงทิ้งด่านสุดท้ายไปฟรี ๆ

        ส่งค่าเป็น true เฉพาะเมื่อผู้ใช้กดยืนยันผ่านคำเตือนของหน้าเว็บมาแล้ว
        จะได้ไม่ถูกถามซ้ำเรื่องเดียวกันสองชั้น
      */
      const data = await api.uploadMission(items, {
        allowUnsafeAlt: delivery.check.warnings.length > 0,
      });
      if (data.status !== 'success') {
        alert('คำสั่งอัปโหลดล้มเหลว: ' + data.message);
        return;
      }
      // เก็บเส้นทางไว้ให้หน้าสถานะแสดงตามโดรนได้
      await api
        .saveActiveWaypoint({
          name: 'active',
          generatedWaypoints: delivery.route,
          returnPath: delivery.returnPath,
          stationPoint: delivery.stationPoint,
          delivery: delivery.payload(),
        })
        .catch((e) => console.error('Failed to save active waypoint', e));
      alert(`ส่งภารกิจขึ้นโดรนเรียบร้อย — ${delivery.pending.length} จุดส่ง`);
    } catch (e) {
      alert('ไม่สามารถเชื่อมต่อ Backend ได้: ' + e.message);
    } finally {
      setIsUploading(false);
    }
  };

  // ---- บันทึก/โหลดจากเซิร์ฟเวอร์ ----
  const handleSave = async () => {
    const name = window.prompt('ตั้งชื่อรายการส่งของ');
    if (!name) return;
    const data = await api.saveMission({ name, delivery: delivery.payload() });
    if (data.status === 'success') alert('บันทึกเรียบร้อย!');
    else alert('Error: ' + data.message);
  };

  const handleLoad = async () => {
    const list = await api.listMissions();
    if (list.status !== 'success' || list.missions.length === 0) {
      return alert('ยังไม่มีรายการที่บันทึกไว้');
    }
    const name = window.prompt(
      `พิมพ์ชื่อรายการที่จะเปิด\n\nที่มีอยู่:\n${list.missions.join('\n')}`,
      list.missions[0]
    );
    if (!name) return;
    const data = await api.getMission(name);
    if (data.status !== 'success') return alert('เปิดไม่ได้: ' + data.message);
    if (!data.data?.delivery) {
      return alert(`"${name}" ไม่ใช่รายการส่งของ — เปิดได้จากหน้าวางแผนการบิน`);
    }
    delivery.load(data.data.delivery);
  };

  // ---- เลเยอร์บนแผนที่ ----
  const mapLayers = (
    <>
      <SatelliteTiles />
      <MapInvalidator />
      <MapEvents
        toolMode={toolMode}
        isMapLocked={toolMode !== 'pan'}
        onMapMove={() => {}}
        onMapClick={handleMapClick}
        currentOffset={currentOffset}
      />
      <MapMouseTracker setCursorPos={setCursorPos} />
      <MapWarper target={warpTarget} setTarget={setWarpTarget} />
      <CenterMapButton
        lat={applyOffset([telemetry.lat, telemetry.lng], currentOffset)[0]}
        lng={applyOffset([telemetry.lat, telemetry.lng], currentOffset)[1]}
      />
      <DroneMarker telemetry={telemetry} currentOffset={currentOffset} />

      {/* เส้นทางที่โดรนจะบินจริง — เริ่มจากฐาน ไล่จุดส่ง แล้วกลับ */}
      {delivery.route.length > 1 && (
        <Polyline
          positions={applyOffset(delivery.route, currentOffset)}
          color="#6aa5fa"
          weight={3}
          dashArray="6, 6"
          interactive={false}
        />
      )}

      {/* หมุดจุดส่ง — เลขบนหมุดคือลำดับในภารกิจ ไม่ใช่ลำดับที่คลิก */}
      {delivery.stops.map((s, i) => {
        const order = delivery.stops.slice(0, i).filter((x) => !x.done).length + 1;
        return (
          <Marker
            key={s.id}
            position={applyOffset([s.lat, s.lng], currentOffset)}
            icon={deliveryIcon(s.done ? '—' : String(order), s.label, s.done, delivery.selectedId === s.id)}
            zIndexOffset={400}
            eventHandlers={{ click: () => delivery.setSelectedId(s.id) }}
          />
        );
      })}

      {/* เส้นทางกลับฐาน + แท่นจอด — ขาแรกต่อจากจุดส่งสุดท้ายให้เห็นด้วย */}
      {delivery.missionEnd && delivery.returnPath.length > 0 && (
        <Polyline
          positions={applyOffset([delivery.missionEnd, delivery.returnPath[0]], currentOffset)}
          color="#4ade80"
          weight={3}
          dashArray="10, 6"
          opacity={0.75}
          interactive={false}
        />
      )}
      {delivery.returnPath.length > 1 && (
        <Polyline
          positions={applyOffset(delivery.returnPath, currentOffset)}
          color="#4ade80"
          weight={3}
          dashArray="10, 6"
          interactive={false}
        />
      )}
      {delivery.stationPoint && (
        <Marker
          position={applyOffset(delivery.stationPoint, currentOffset)}
          icon={stationIcon()}
          zIndexOffset={500}
        />
      )}


      {/* เส้นทางที่การจำลองใช้จริง — เห็นเฉพาะตอนกำลังจำลอง */}
      {sim.simPosition && delivery.simRoute.length > 1 && (
        <Polyline
          positions={applyOffset(delivery.simRoute.map((n) => [n.lat, n.lng]), currentOffset)}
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

      {/* ระหว่างวาดเส้นทางกลับ */}
      {draftReturn.length > 0 && (
        <>
          {/* ยึดไว้ที่จุดส่งสุดท้าย จะได้เห็นขาแรกตั้งแต่คลิกแรก */}
          <Polyline
            positions={applyOffset(
              delivery.missionEnd ? [delivery.missionEnd, ...draftReturn] : draftReturn,
              currentOffset
            )}
            color="#4ade80"
            weight={3}
            dashArray="4, 8"
          />
          {draftReturn.map((pt, i) => (
            <Marker
              key={`draft-${i}`}
              position={applyOffset(pt, currentOffset)}
              icon={dotIcon('#4ade80', 10, '#14532d')}
            />
          ))}
        </>
      )}
    </>
  );

  const mapContent = (
    <>
      {/* แถบเครื่องมือ — สี่อันพอ เพราะหน้านี้ไม่มีงานวาดรูปทรง */}
      <div className="maptool">
        <div className="maptool-bar">
          {TOOLS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`maptool-btn${toolMode === id ? ' is-on' : ''}`}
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
        {toolMode !== 'pan' && (
          <div className="coord-warp">
            <span className="field-hint" style={{ margin: 0 }}>
              {toolMode === 'stop' && 'คลิกตรงหน้าบ้านที่ต้องไปส่ง'}
              {toolMode === 'station' && 'คลิกตรงแท่นจอด'}
              {toolMode === 'return' && `คลิกไล่เส้นทางกลับ (${draftReturn.length} จุด)`}
            </span>
          </div>
        )}
      </div>

      <MapContainer key="delivery-map" center={DEFAULT_CENTER} zoom={18} style={{ width: '100%', height: '100%' }} zoomControl={false}>
        {mapLayers}
      </MapContainer>
    </>
  );

  const panelFooter = drawingReturn ? (
    <>
      <button className="donaus-btn primary block lg" onClick={finishReturn} disabled={draftReturn.length === 0}>
        <Navigation size={18} /> ยืนยันเส้นทางกลับ ({draftReturn.length} จุด)
      </button>
      <button className="donaus-btn danger-soft block" onClick={cancelReturn}>
        <Trash2 size={16} /> ยกเลิก
      </button>
    </>
  ) : (
    <>
      <button
        className="donaus-btn success block lg"
        onClick={handleUpload}
        disabled={isUploading || !pixhawkConnected || delivery.pending.length === 0}
      >
        <Send size={18} />
        {isUploading ? 'กำลังส่งข้อมูล...' : `ส่งขึ้นโดรน (${delivery.pending.length} จุดส่ง)`}
      </button>

      {/* บอกเหตุผลที่ปุ่มกดไม่ได้ ไม่ใช่ปล่อยให้ปุ่มเทาแล้วผู้ใช้เดาเอง */}
      {delivery.pending.length === 0 && (
        <div className="field-hint" style={{ textAlign: 'center', marginTop: 0 }}>
          ยังไม่มีจุดส่ง — กด &ldquo;ปักจุดส่งบนแผนที่&rdquo; แล้วคลิกบนแผนที่
        </div>
      )}
      {delivery.pending.length > 0 && !pixhawkConnected && (
        <div className="field-hint" style={{ textAlign: 'center', marginTop: 0 }}>
          ยังไม่ได้เชื่อมต่อบอร์ด — กดปุ่มสถานะมุมขวาบน
        </div>
      )}
      {delivery.check.errors.length > 0 && (
        <div className="field-hint" style={{ textAlign: 'center', marginTop: 0, color: 'var(--accent-red)' }}>
          มี {delivery.check.errors.length} เรื่องที่ต้องแก้ก่อนส่ง
        </div>
      )}
    </>
  );

  return (
    <WorkArea
      map={mapContent}
      title="ส่งของ"
      icon={<Package size={15} />}
      summary={delivery.pending.length > 0
        ? `${delivery.pending.length} จุด · ${formatApprox(delivery.est.seconds)}`
        : 'ยังไม่มีจุดส่ง'}
      footer={panelFooter}
      storageKey="panel.delivery"
    >
      <div className="panel-group-label">ขั้นตอนการส่งของ</div>

      <StopListSection
        delivery={delivery}
        pickingStop={toolMode === 'stop'}
        onPickStop={() => pickTool('stop')}
        step="1"
      />

      <ReleaseSection delivery={delivery} step="2" />

      <ReturnPathSection
        plan={delivery}
        toolMode={toolMode}
        onPickTool={pickTool}
        step="3"
        fallbackEnd="rtl"
      />

      {/* ---- สรุปก่อนบิน ---- */}
      {delivery.pending.length > 0 && (
        <CollapsibleSection
          id="deliveryinfo"
          title="ตรวจสอบก่อนบิน"
          icon={<Info size={15} />}
          step="4"
          accent="var(--accent-green)"
          summary={`${formatApprox(delivery.est.seconds)} · ${items.length} รายการ`}
          defaultOpen
        >
          <div className="stat-rows">
            <Row label="เวลารวมที่คาดว่าใช้" value={formatDuration(delivery.est.seconds)} />
            <Row label="— เวลาบินระหว่างจุด" value={formatDuration(delivery.est.seconds - delivery.est.stopSeconds)} />
            <Row label="— เวลาที่อยู่ที่จุดส่ง" value={formatDuration(delivery.est.stopSeconds)} />
            <Row label="ระยะทางรวม" value={`${(delivery.summary.distance / 1000).toFixed(2)} กม.`} />
            <Row label="รายการที่จะส่งขึ้นบอร์ด" value={`${items.length} / ${MAX_MISSION_ITEMS}`} />
          </div>

          {/*
            เวลาที่ "อยู่ที่จุดส่ง" ต้องแยกบรรทัดให้เห็น

            คนวางแผนจะประเมินจากระยะทางเสมอ แล้วแปลกใจว่าทำไมแบตหมดก่อนครบจุด
            การเห็นว่าครึ่งหนึ่งของเวลาหมดไปกับการลอยรอตรงจุดส่ง เปลี่ยนวิธี
            ตัดสินใจ — ไปลดเวลาลอยรอหรือแบ่งรอบ แทนที่จะไปลดระยะทาง
          */}
          <div className={`alert-box ${batt.fits ? 'ok' : 'danger'}`} style={{ marginTop: 'var(--sp-3)' }}>
            {batt.fits ? <Info size={14} /> : <AlertTriangle size={14} />}
            <span>
              {batt.fits
                ? `แบตน่าจะพอ — ใช้ไปราว ${batt.usedPercent}% ของเวลาบินที่ใช้ได้จริง `
                  + `(กันสำรองไว้ ${DRONE_DEFAULTS.reservePercent}% แล้ว)`
                : `แบตอาจไม่พอ — ภารกิจนี้ใช้ ${formatDuration(delivery.est.seconds)} `
                  + `แต่เวลาที่ใช้ได้จริงหลังกันสำรองคือ ${formatDuration(batt.usableSeconds)} `
                  + '· ติ๊กจุดที่ยังไม่ต้องส่งรอบนี้เป็น "ส่งแล้ว" แล้วแบ่งบินสองรอบ'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 'var(--sp-2)', marginTop: 'var(--sp-3)' }}>
            <button className="donaus-btn" style={{ flex: 1 }} onClick={handleSave}>
              บันทึกรายการนี้
            </button>
            <button className="donaus-btn" style={{ flex: 1 }} onClick={handleLoad}>
              เปิดรายการที่บันทึกไว้
            </button>
          </div>
        </CollapsibleSection>
      )}

      {delivery.pending.length > 0 && (
        <SimulationSection sim={sim} route={delivery.simRoute} altFrameId={delivery.altFrameId} />
      )}

      {delivery.pending.length === 0 && (
        <div className="panel-card">
          <div className="card-title">
            <Package size={14} /> ใช้หน้านี้ทำอะไร
          </div>
          <p className="field-hint" style={{ marginTop: 0, marginBottom: 0 }}>
            ปักจุดปลายทางลงบนแผนที่ทีละจุด (เช่น หน้าบ้านแต่ละหลัง) แล้วระบบจะ
            สร้างภารกิจที่ให้โดรนบินไปแต่ละจุดที่ความสูงเดินทางที่ปลอดภัย
            ลดระดับลงมาปล่อยของ แล้วไต่กลับขึ้นไปจุดถัดไป จนครบทุกจุดแล้วกลับฐาน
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

export default DeliveryPage;
