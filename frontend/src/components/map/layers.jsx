// ==========================================
// เลเยอร์ที่ใช้ซ้ำบนแผนที่ทั้งหน้าวางแผนและหน้าสถานะ
// ==========================================
import React from 'react';
import { Marker, Polyline, Popup, TileLayer } from 'react-leaflet';
import * as turf from '@turf/turf';
import {
  altitudeLabel, arrowIcon, dotIcon, getDroneIcon, waypointIcon, startLabel, endLabel,
} from './icons';
import { applyOffset } from '../../lib/geo';
import { GOOGLE_MAPS_API_KEY } from '../../config';

/**
 * แผนที่ดาวเทียม + ป้ายชื่อ ของ Google
 *
 * ต่อ &key= ให้เฉพาะตอนที่ตั้งคีย์ไว้จริง — ปลายทางนี้ไม่ตรวจคีย์ ถ้าส่ง
 * ค่าว่างไปจะได้ query string ที่ไม่มีความหมายติดไปกับทุกคำขอ tile
 */
const SAT_URL = 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}';

export const SatelliteTiles = () => (
  <TileLayer
    url={GOOGLE_MAPS_API_KEY ? `${SAT_URL}&key=${GOOGLE_MAPS_API_KEY}` : SAT_URL}
    maxZoom={22}
    maxNativeZoom={20}
    attribution="&copy; Google Maps"
  />
);

/**
 * ตำแหน่งโดรน + เส้นชี้ทิศหัว
 *
 * วาดสองเส้นซ้อนกันเพื่อให้ดูออกง่ายทุกระดับการซูม
 *   - เส้นทึบสั้น 15 เมตร = "หัวโดรน" บอกทิศชัด ๆ ตอนซูมเข้า
 *   - เส้นประยาว 5 กิโลเมตร = แนวเล็งไกล ๆ ตอนซูมออก
 */
export function DroneMarker({ telemetry, currentOffset, showHeading = true }) {
  const { lat, lng, heading } = telemetry;

  const lines = React.useMemo(() => {
    if (!lat || !lng || heading === undefined || heading === null) return null;
    const origin = turf.point([lng, lat]);
    const project = (km) => {
      const p = turf.destination(origin, km, heading, { units: 'kilometers' });
      return [p.geometry.coordinates[1], p.geometry.coordinates[0]];
    };
    return { here: [lat, lng], nose: project(0.015), far: project(5.0) };
  }, [lat, lng, heading]);

  return (
    <>
      {showHeading && lines && (
        <>
          <Polyline
            positions={applyOffset([lines.here, lines.far], currentOffset)}
            color="#e11d48"
            weight={2}
            dashArray="6, 8"
            opacity={0.55}
            interactive={false}
          />
          <Polyline
            positions={applyOffset([lines.here, lines.nose], currentOffset)}
            color="#e11d48"
            weight={5}
            opacity={0.95}
            interactive={false}
          />
        </>
      )}
      <Marker
        position={applyOffset([lat, lng], currentOffset)}
        icon={getDroneIcon(heading)}
        interactive={false}
      >
        <Popup>
          <div>
            <strong>DR-01 Drone</strong>
            <br />
            Lat: {Number(lat || 0).toFixed(7)}
            <br />
            Lng: {Number(lng || 0).toFixed(7)}
            <br />
            สูง: {Number(telemetry.alt || 0).toFixed(1)} ม.
            <br />
            ทิศหัวโดรน: {Math.round(heading || 0)}°
          </div>
        </Popup>
      </Marker>
    </>
  );
}

/**
 * เส้นทางภารกิจ + หมุด (พร้อมความสูงรายจุด)
 *
 * เมื่อจุดเยอะ จะแสดงเฉพาะหมุดเริ่ม/จบ เพื่อไม่ให้เบราว์เซอร์ค้าง
 *
 * @param {number[]} [altitudes]  ความสูงรายจุด (เมตร) — มีเมื่อไหร่จะโชว์ป้ายบนหมุด
 * @param {number}   [minAlt]     ต่ำกว่านี้ป้ายจะเปลี่ยนเป็นสีเตือน
 * @param {function} [onPointClick] กดหมุดแล้วเรียก (index) — ใช้เปิดช่องแก้ความสูง
 *
 * @param {number} [weight]        ความหนาเส้น
 * @param {number} [opacity]       ความทึบของเส้น
 * @param {string} [dashArray]     ลายเส้นประ
 * @param {string} [markerStyle]   'full' = หมุดพร้อมป้าย · 'dot' = จุดเล็กเปล่า ๆ
 * @param {boolean} [showEndLabels] โชว์ป้าย START/END ไหม
 *
 * สี่ตัวหลังมีไว้ทำ "เส้นอ้างอิงจาง ๆ" ที่ยังลากหมุดแก้ได้ แต่ไม่แย่งสายตา
 * ไปจากเส้นหลัก — ใช้ตอนที่ต้องวาดสองเส้นพร้อมกัน (ก่อน/หลังลดจุด)
 */
export function MissionPath({
  waypoints,
  currentOffset,
  // เขียว — แยกจากสีแดงของตัวโดรนกับเส้นทิศหัวให้ชัด
  // ของเดิมเป็นฟ้า #2563eb ซึ่งใกล้กับสีลำตัวโดรนจำลอง มองบนภาพดาวเทียม
  // แล้วแยกไม่ออกว่าอันไหนเส้นทาง อันไหนตัวโดรน
  color = '#22c55e',
  draggable = false,
  onDrag,
  onDelete,
  onPointClick,
  showArrows = true,
  markerLimit = 150,
  altitudes = null,
  minAlt = 0,
  weight = 3,
  opacity = 1,
  dashArray,
  markerStyle = 'full',
  showEndLabels = true,
}) {
  if (!waypoints || waypoints.length === 0) return null;

  const tooMany = waypoints.length > markerLimit;
  const skipInterval = Math.max(1, Math.floor(waypoints.length / 40));
  // ป้ายความสูงกินพื้นที่มาก ถ้าโชว์ทุกจุดตอนมีเป็นร้อยจุดจะอ่านไม่ออกเลย
  const altStep = Math.max(1, Math.ceil(waypoints.length / 25));

  return (
    <>
      <Polyline
        positions={applyOffset(waypoints, currentOffset)}
        color={color}
        weight={weight}
        opacity={opacity}
        dashArray={dashArray}
      />

      {waypoints.map((wp, idx) => {
        const isStart = idx === 0;
        const isEnd = idx === waypoints.length - 1;
        if (tooMany && !isStart && !isEnd) return null;

        const marked = showEndLabels && (isStart || isEnd);
        const bg = marked ? (isStart ? '#f59e0b' : '#dc2626') : color;
        let label = marked ? (isStart ? startLabel : endLabel) : '';

        const alt = altitudes ? altitudes[idx] : null;
        const showAlt = alt != null && (isStart || isEnd || idx % altStep === 0);
        if (showAlt) label += altitudeLabel(Number(alt).toFixed(0), minAlt > 0 && alt < minAlt);

        return (
          <Marker
            key={`wp-${idx}`}
            position={applyOffset(wp, currentOffset)}
            draggable={draggable}
            zIndexOffset={isStart || isEnd ? 1000 : 0}
            eventHandlers={{
              ...(draggable ? { dragend: (e) => onDrag?.(idx, e), contextmenu: () => onDelete?.(idx) } : {}),
              ...(onPointClick ? { click: () => onPointClick(idx) } : {}),
            }}
            /* 'dot' = จุดเล็กเปล่า ๆ สำหรับเส้นอ้างอิง ไม่มีป้ายอะไรมาแย่งสายตา
               แต่ยังลากได้เหมือนเดิม เพราะเส้นอ้างอิงคือเส้นที่ใช้แก้ */
            icon={markerStyle === 'dot'
              ? dotIcon(color, 9, 'rgba(21,24,28,0.85)')
              : waypointIcon(bg, label)}
          >
            <Popup>
              Waypoint {idx + 1}
              {alt != null && (
                <>
                  <br />
                  ความสูง {Number(alt).toFixed(1)} ม.
                </>
              )}
              {draggable && (
                <>
                  <br />
                  <small>คลิกขวาเพื่อลบ</small>
                </>
              )}
            </Popup>
          </Marker>
        );
      })}

      {showArrows &&
        waypoints.map((wp, idx) => {
          if (idx === waypoints.length - 1) return null;
          if (idx % skipInterval !== 0) return null;
          const next = waypoints[idx + 1];
          const a = turf.point([wp[1], wp[0]]);
          const b = turf.point([next[1], next[0]]);
          const bearing = turf.bearing(a, b);
          const mid = turf.midpoint(a, b);
          return (
            <Marker
              key={`arrow-${idx}`}
              position={applyOffset(
                [mid.geometry.coordinates[1], mid.geometry.coordinates[0]],
                currentOffset
              )}
              icon={arrowIcon(bearing, color)}
              interactive={false}
            />
          );
        })}
    </>
  );
}
