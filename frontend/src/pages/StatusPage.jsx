// ==========================================
// หน้า "สถานะ" — แผนที่สด + แผงข้อมูลโดรน
// ==========================================
//
// เปลี่ยนจากของเดิมยังไง
// -------------------
// เดิมเป็นการ์ดลอยสองคอลัมน์ทับบนแผนที่ พับเก็บได้คนละอัน และย่อด้วย
// transform: scale(0.68) บนมือถือ (ตัวอักษรเบลอ เป้ากดเล็กจนกดพลาด)
//
// ตอนนี้ใช้โครงเดียวกับหน้าวางแผน — แผนที่ + แผงขวา ผ่าน <WorkArea>
// ได้สามอย่าง
//   1. เรียนรู้ครั้งเดียวใช้ได้ทั้งสองหน้า
//   2. แผนที่ไม่ถูกการ์ดทับ เห็นเส้นทางเต็ม ๆ
//   3. บนมือถือกลายเป็นแผ่นเลื่อนขึ้นจากล่างแบบเดียวกัน ไม่มีการย่อภาพ
//
// ค่าที่ต้องรู้ตลอดเวลา (ความสูง แบต โหมด GPS ลิงก์) ย้ายไปอยู่บนแถบ HUD
// ของ App แล้ว หน้านี้จึงเหลือแต่ของที่ "ดูเป็นครั้ง ๆ" — รายละเอียดแบต
// เข็มทิศ ตัวจับเวลาบิน และสรุปภารกิจที่อยู่ในโดรน
import React, { useEffect, useState } from 'react';
import { MapContainer, Polygon, Polyline } from 'react-leaflet';
import { Activity } from 'lucide-react';

import * as turf from '@turf/turf';

import { DEFAULT_CENTER, DRONE_DEFAULTS } from '../config';
import * as api from '../lib/api';
import { applyOffset, pathLengthM } from '../lib/geo';
import { CenterMapButton, MapInvalidator } from '../components/map/MapControls';
import { MissionPath, DroneMarker, SatelliteTiles } from '../components/map/layers';
import WorkArea from '../components/layout/WorkArea';
import {
  ActiveMissionCard, ArmModeCards, BatteryCard,
  GpsCards, LinkHealthBar, FlightTimerCard,
} from '../components/status/StatusOverlays';

/** เวลาบินหนึ่งก้อนแบต (วินาที) — ใช้เป็นค่าเริ่มต้นของตัวจับเวลา */
const FLIGHT_TIME_S = DRONE_DEFAULTS.flightTimeMin * 60;

/** คำนวณพื้นที่ของ polygon (ตร.ม.) */
function polygonArea(poly) {
  if (!poly || poly.length < 3) return 0;
  try {
    const ring = [...poly];
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.abs(first[0] - last[0]) > 1e-9 || Math.abs(first[1] - last[1]) > 1e-9) ring.push(first);
    return turf.area(turf.polygon([ring.map((p) => [p[1], p[0]])]));
  } catch (e) {
    return 0;
  }
}

export function StatusPage({ telemetry, pathHistory, mapOffset, board }) {
  const [showWaypoints, setShowWaypoints] = useState(true);
  const [flightTimer, setFlightTimer] = useState(FLIGHT_TIME_S);
  const [isTimerRunning, setIsTimerRunning] = useState(false);

  // ภารกิจที่กำลังใช้งานอยู่จริง (แยกจากแผนที่กำลังวางในหน้า "วางแผนการบิน")
  const [active, setActive] = useState({
    savedPolygon: [], obstacles: [], waypoints: [], altitude: null, stats: { distance: 0, area: 0 },
  });

  const currentOffset = mapOffset;

  // โหลดแผนที่ใช้งานอยู่จากเซิร์ฟเวอร์เมื่อเข้าหน้านี้
  useEffect(() => {
    let cancelled = false;
    api
      .getActiveWaypoint()
      .then((data) => {
        if (cancelled || data.status !== 'success') return;
        const d = data.data || {};
        const wps = d.generatedWaypoints || [];
        const poly = d.savedPolygon || [];
        setActive({
          savedPolygon: poly,
          obstacles: d.obstacles || [],
          waypoints: wps,
          altitude: d.altitude || null,
          stats: { distance: pathLengthM(wps), area: polygonArea(poly) },
        });
      })
      .catch((e) => console.error(e));
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * นับถอยหลังเวลาบินขณะติดอาวุธ
   *
   * ของรถจับเวลา "เติมน้ำมัน" ซึ่งเกินเวลาแล้วก็แค่รถจอด
   * ของโดรนคือเวลาที่เหลือก่อนแบตหมดกลางอากาศ จึงต้องนับตั้งแต่ติดอาวุธ
   * ไม่ใช่รอให้เข้าโหมด AUTO ก่อน — ช่วงยกขึ้นทดสอบก็กินแบตเท่ากัน
   */
  useEffect(() => {
    setIsTimerRunning(!!telemetry.armed);
  }, [telemetry.armed]);

  useEffect(() => {
    if (!isTimerRunning) return undefined;
    if (flightTimer === 0) {
      alert('แจ้งเตือน: ครบเวลาบินของแบตก้อนนี้แล้ว — นำโดรนลงจอด');
      setFlightTimer(FLIGHT_TIME_S);
      return undefined;
    }
    const interval = setInterval(() => setFlightTimer((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(interval);
  }, [isTimerRunning, flightTimer]);

  const mapContent = (
    <MapContainer
      key="status-map"
      center={[telemetry.lat || DEFAULT_CENTER[0], telemetry.lng || DEFAULT_CENTER[1]]}
      zoom={18}
      style={{ width: '100%', height: '100%' }}
      zoomControl={false}
    >
      <MapInvalidator />
      <SatelliteTiles />
      <CenterMapButton
        lat={applyOffset([telemetry.lat, telemetry.lng], currentOffset)[0]}
        lng={applyOffset([telemetry.lat, telemetry.lng], currentOffset)[1]}
      />

      {showWaypoints && (
        <>
          <MissionPath waypoints={active.waypoints} currentOffset={currentOffset} color="#2563eb" markerLimit={200} />
          {active.savedPolygon.length > 0 && (
            <Polygon positions={applyOffset(active.savedPolygon, currentOffset)} color="#0ea5e9" fillColor="#38bdf8" fillOpacity={0.12} weight={3} interactive={false} />
          )}
          {active.obstacles.map((obs, idx) => (
            <Polygon
              key={`status-obs-${idx}`}
              positions={applyOffset(obs, currentOffset)}
              color="#dc2626"
              fillColor="#ef4444"
              fillOpacity={0.35}
              weight={2}
              interactive={false}
            />
          ))}
        </>
      )}

      {/* ร่องรอยที่โดรนบินผ่านจริง */}
      {pathHistory.length > 1 && (
        <Polyline positions={applyOffset(pathHistory, currentOffset)} color="#f59e0b" weight={4} opacity={0.85} interactive={false} />
      )}

      <DroneMarker telemetry={telemetry} currentOffset={currentOffset} />
    </MapContainer>
  );

  return (
    <WorkArea
      map={mapContent}
      title="สถานะโดรน"
      icon={<Activity size={15} />}
      summary={`${Number(telemetry.alt || 0).toFixed(0)} ม. · ${telemetry.mode || '—'}`}
      storageKey="panel.status"
    >
      {/* ต้องอยู่บนสุด — เป็นเรื่องที่ต้องรู้ก่อนดูอย่างอื่นทั้งหมด */}
      <LinkHealthBar telemetry={telemetry} />

      <div className="panel-group-label">การบิน</div>
      <ArmModeCards telemetry={telemetry} />

      <div className="panel-group-label">พลังงาน</div>
      <BatteryCard telemetry={telemetry} />
      <FlightTimerCard
        flightTimer={flightTimer}
        setFlightTimer={setFlightTimer}
        isTimerRunning={isTimerRunning}
        setIsTimerRunning={setIsTimerRunning}
        telemetry={telemetry}
        resetTo={FLIGHT_TIME_S}
      />

      <div className="panel-group-label">ตำแหน่ง</div>
      <GpsCards telemetry={telemetry} showWaypoints={showWaypoints} setShowWaypoints={setShowWaypoints} />

      <div className="panel-group-label">ภารกิจในโดรน</div>
      <ActiveMissionCard
        waypointCount={active.waypoints.length}
        missionStats={active.stats}
        points={active.waypoints}
        board={board}
        altitude={active.altitude}
      />
    </WorkArea>
  );
}

export default StatusPage;
