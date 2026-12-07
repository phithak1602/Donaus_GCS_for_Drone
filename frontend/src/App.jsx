// ==========================================
// โครงหลักของแอป: แถบเมนูซ้าย + แถบหัว + สลับหน้า
// ==========================================
//
// สถานีควบคุมภาคพื้นสำหรับโดรน ArduPilot Copter V4.7.1
//
// โครงสร้างโปรเจกต์ (frontend/src)
// --------------------------------
//   index.css            ธีมเทาเข้ม — สีทั้งชุดอยู่ใน :root ที่เดียว
//   config.js            ค่าคงที่: API base, ค่าเริ่มต้นของโดรน, หน่วยพารามิเตอร์ Copter
//   lib/geo.js           ฟังก์ชันพิกัด/เรขาคณิต
//   lib/altitude.js      โปรไฟล์ความสูงรายจุด + ด่านตรวจความปลอดภัย
//   lib/survey.js        ระยะห่างแนวบินจากกล้อง/ความสูง (งานถ่ายภาพทางอากาศ)
//   lib/copterParams.js  อ่าน/เขียนพารามิเตอร์ Copter พร้อมแปลงหน่วย ซม. <-> ม.
//   lib/drone.js         ขนาดตัวโดรน ใช้ตรวจระยะเฉียดสิ่งกีดขวาง
//   lib/simplify.js      ลดจำนวน waypoint ให้เหมือน Mission Planner
//   lib/missionFormat.js อ่าน/เขียนไฟล์ .waypoints และ .mission + สร้างรายการภารกิจ
//   lib/missionTime.js   ประมาณเวลาบิน (ไต่ · บินราบ · กลับฐาน · ลงจอด)
//   lib/returnPath.js    ด่านตรวจเส้นทางกลับฐานที่วาดเอง (ใช้ร่วมสองหน้า)
//   lib/delivery.js      ภารกิจส่งของ: จุดส่ง · วิธีปล่อยของ · เวลาที่จุดส่ง
//   lib/patrol.js        ภารกิจลาดตระเวน: ตารางเวลา · รอบต่อไป · เวลาลอยดู
//   lib/pathPlanner.js   สร้างเส้นทางกวาดพื้นที่ + หลบเขตห้ามบิน
//   lib/api.js           รวมการเรียก backend
//   hooks/               useTelemetry, useMissionPlan, useDeliveryPlan, usePatrolPlan,
//                        useShapeDrawing, useSimulation
//   components/map/      ไอคอน, ตัวควบคุมแผนที่, เลเยอร์, ตัวแก้ไขรูปทรง
//   components/common/   Modal, Toast, Spinner, ErrorBoundary
//   components/modals/   ConnectionModal, MissionManagerModal
//   components/planner/  แผงเครื่องมือหน้าวางแผน (แยกเป็นส่วน ๆ)
//   components/delivery/ แผงจุดส่งของและวิธีปล่อยของ
//   components/patrol/   แผงเส้นทางลาดตระเวนและตารางเวลา
//   components/status/   การ์ดข้อมูลหน้าสถานะ
//   pages/               PlannerPage, DeliveryPage, PatrolPage, StatusPage,
//                        RtkPage, SettingsPage

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, ChevronDown, Map as MapIcon, Package, Radar, Radio, Settings } from 'lucide-react';

import './index.css';
import logoImg from './assets/logo.png';

import * as api from './lib/api';
import { useTelemetry } from './hooks/useTelemetry';
import { useMissionPlan } from './hooks/useMissionPlan';
import { droneFootprint } from './lib/drone';
import { flightProfile } from './lib/copterParams';
import { useBoardParams } from './hooks/useBoardParams';
import { DRONE_DEFAULTS } from './config';

import {
  ConnectingModal, ErrorBoundary, MissionProgressModal, Toasts,
} from './components/common/Feedback';
import ConnectionModal from './components/modals/ConnectionModal';
import HudBar from './components/layout/HudBar';

import PlannerPage from './pages/PlannerPage';
import DeliveryPage from './pages/DeliveryPage';
import PatrolPage from './pages/PatrolPage';
import StatusPage from './pages/StatusPage';
import RtkPage from './pages/RtkPage';
import SettingsPage from './pages/SettingsPage';

/**
 * หน้าทั้งหมดของระบบ
 *
 * ไม่ต้องมี title แยกอีกแล้ว เพราะแท็บที่ถูกเลือกอยู่บอกตัวเองว่านี่คือหน้าอะไร
 * การเอาชื่อหน้าไปโชว์ซ้ำในแถบหัวเป็นการใช้ที่ว่างแถวหนึ่งเพื่อบอกสิ่งที่
 * ผู้ใช้เห็นอยู่แล้ว
 *
 * short = ชื่อที่ใช้บนแถบล่างของมือถือ  พอมีห้าแท็บ แต่ละแท็บเหลือกว้างราว
 * 72 px บนจอ 360 px ซึ่งไม่พอสำหรับ "วางแผนการบิน"  ถ้าปล่อยให้ตัดด้วย
 * ellipsis จะได้ "วางแผนกา…" ที่อ่านแล้วสะดุด — ตั้งชื่อย่อไว้เองดีกว่า
 */
const PAGES = [
  { id: 'status', label: 'สถานะ', icon: Activity },
  { id: 'planner', label: 'วางแผนการบิน', short: 'วางแผน', icon: MapIcon },
  { id: 'delivery', label: 'ส่งของ', icon: Package },
  { id: 'patrol', label: 'ลาดตระเวน', short: 'ตระเวน', icon: Radar },
  { id: 'rtk', label: 'RTK', icon: Radio },
  { id: 'settings', label: 'ตั้งค่า', icon: Settings },
];

/**
 * เปิดหน้าไหนก่อน
 *
 * ถ้ามาจาก captive portal ของฮอตสปอต (backend redirect มาที่ /?wifi=setup)
 * ให้เด้งเข้าหน้าตั้งค่า WiFi ทันที เพราะผู้ใช้ต่อฮอตสปอตเข้ามาก็เพื่อตั้งค่านี้
 */
function initialPage() {
  if (typeof window === 'undefined') return 'status';
  return new URLSearchParams(window.location.search).get('wifi') === 'setup' ? 'settings' : 'status';
}

function App() {
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [mapOffset, setMapOffset] = useState({ dLat: 0, dLng: 0 });

  const tel = useTelemetry();

  /**
   * ค่าจากบอร์ดจริงที่การวางแผนต้องใช้
   *
   * ArduCopter เก็บพารามิเตอร์เป็นเซนติเมตรเกือบทั้งหมด flightProfile()
   * แปลงให้เป็นเมตร/เมตรต่อวินาทีก่อนส่งต่อ จะได้ไม่มีที่ไหนคูณ 100 เอง
   */
  const board = useBoardParams(tel.pixhawkConnected);
  const profile = useMemo(() => flightProfile(board?.params), [board?.params]);

  /**
   * ขนาดตัวโดรน ใช้ตรวจว่าระยะเผื่อรอบเขตห้ามบินพอให้ใบพัดพ้นไหม
   *
   * เส้นทางที่วางคือเส้นทางของจุด GPS กลางลำ แต่ของที่ชนคือปลายใบพัด
   * บวกกับความคลาดเคลื่อนของตำแหน่งและการดริฟต์ตามลม
   */
  const droneFoot = useMemo(() => droneFootprint(DRONE_DEFAULTS.frameRadius, 1.0), []);

  const planOpts = useMemo(() => ({
    droneFootprint: droneFoot,
    turnRadius: profile.wpRadius,
    fenceAltMax: profile.fenceAltMax,
  }), [droneFoot, profile.wpRadius, profile.fenceAltMax]);

  const plan = useMissionPlan(planOpts);

  // ---- การเชื่อมต่อบอร์ด ----
  const [showConnectionModal, setShowConnectionModal] = useState(false);
  const [comPort, setComPort] = useState('');
  const [baudRate, setBaudRate] = useState(57600);
  const [availablePorts, setAvailablePorts] = useState([]);
  // ระหว่างเชื่อมต่อ/ตัดการเชื่อมต่อ เก็บข้อมูลไว้โชว์หน้าต่างความคืบหน้า
  const [connecting, setConnecting] = useState(null);

  const fetchPorts = useCallback(async () => {
    try {
      const data = await api.getPorts();
      const ports = data?.ports || [];
      setAvailablePorts(ports);
      // ยังไม่ได้เลือกพอร์ต ก็เลือกตัวแรกให้เลย จะได้กดเชื่อมต่อได้ทันที
      setComPort((prev) => prev || (ports[0] ? ports[0].device : ''));
    } catch (e) {
      console.error('Failed to fetch ports', e);
    }
  }, []);

  // โหลดรายชื่อพอร์ตครั้งแรก และทุกครั้งที่เปิดหน้าต่างเชื่อมต่อ
  useEffect(() => { fetchPorts(); }, [fetchPorts]);
  useEffect(() => { if (showConnectionModal) fetchPorts(); }, [showConnectionModal, fetchPorts]);

  /*
    เชื่อมต่อ/ตัดการเชื่อมต่อบอร์ด

    ต้องแสดงสาเหตุเมื่อต่อไม่ติด
    ------------------------
    ของเดิมเรียก api.connectPixhawk() แล้ว **ทิ้งคำตอบ** ทั้งที่ backend
    ส่งสาเหตุกลับมาเป็นข้อความอยู่แล้ว (baud ไม่ตรง · วิทยุไม่เปิด ·
    เลือกพอร์ตผิดตัว · เปิดพอร์ตได้แต่ส่งคำสั่งกลับไม่ได้)  ผลคือกดเชื่อมต่อ
    แล้วหน้าต่างปิดไปเฉย ๆ สถานะยังขึ้น "ยังไม่เชื่อมต่อ" โดยไม่บอกอะไรเลย
    ซึ่งเป็นจุดที่เจ็บที่สุดตอนต่อบอร์ดจริงครั้งแรก เพราะต้องเดาเองว่าพลาดตรงไหน
  */
  const togglePixhawkConnection = useCallback(async () => {
    if (tel.pixhawkConnected) {
      setConnecting({ mode: 'disconnect' });
      try { await api.disconnectPixhawk(); } catch (e) { console.error(e); }
      setConnecting(null);
      return;
    }
    if (!comPort) return;
    const info = { mode: 'connect', port: comPort, baud: baudRate };
    setConnecting(info);
    try {
      const data = await api.connectPixhawk(comPort, baudRate);
      if (data?.status !== 'success') {
        // ค้างหน้าต่างไว้พร้อมเหตุผล ให้ผู้ใช้อ่านแล้วกดปิดเอง
        setConnecting({ ...info, error: data?.message || 'เชื่อมต่อไม่สำเร็จ (ไม่มีรายละเอียด)' });
        return;
      }
    } catch (e) {
      // เรียก API ไม่ถึงเลย = backend ไม่ได้รัน หรือพอร์ตของ backend ไม่ตรง
      setConnecting({
        ...info,
        error: `ติดต่อ backend ไม่ได้: ${e.message || e} — ตรวจว่า python main.py ยังรันอยู่`,
      });
      return;
    }
    setConnecting(null);
    setShowConnectionModal(false);
  }, [tel.pixhawkConnected, comPort, baudRate]);

  return (
    <div className="app-shell">
      {/*
        แถบหัว: แบรนด์ + เมนูแบบแท็บ + สถานะการเชื่อมต่อ

        ย้ายเมนูจากแถบซ้ายขึ้นมาไว้ที่นี่ ได้ความกว้างคืนให้แผนที่ 220 px
        ซึ่งเป็นพื้นที่ที่มีค่าที่สุดของหน้าจอ GCS
        บนมือถือ CSS ย้ายแท็บชุดเดียวกันนี้ลงไปเป็นแถบล่างที่นิ้วโป้งเอื้อมถึง
      */}
      <header className="app-topbar">
        <nav className="nav-tabs" aria-label="เมนูหลัก">
          {PAGES.map(({ id, label, short, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nav-tab${currentPage === id ? ' is-active' : ''}`}
              onClick={() => setCurrentPage(id)}
              aria-current={currentPage === id ? 'page' : undefined}
              aria-label={label}
            >
              <Icon size={15} />
              {/* ชื่อเต็มบนจอกว้าง ชื่อย่อบนแถบล่างของมือถือ — สลับด้วย CSS
                  ไม่ใช่ด้วย JS เพราะต้องเปลี่ยนตามการหมุนจอทันทีโดยไม่ re-render */}
              <span className={short ? 'nav-tab-full' : undefined}>{label}</span>
              {short && <span className="nav-tab-short">{short}</span>}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          {/* แบรนด์อยู่กลุ่มเดียวกับปุ่มสถานะทางขวา — เหตุผลอยู่ที่ .brand ใน index.css */}
          <div className="brand">
            <img src={logoImg} alt="Donaus" />
            <span className="brand-text">
              <span className="brand-name">Donaus Drone</span>
              <span className="brand-sub">Ground Control</span>
            </span>
          </div>

          <button
            type="button"
            className={`link-pill ${tel.pixhawkConnected ? 'is-online' : 'is-offline'}`}
            onClick={() => setShowConnectionModal(true)}
            title={tel.pixhawkConnected ? 'เชื่อมต่อบอร์ดแล้ว — กดเพื่อตัดการเชื่อมต่อ' : 'กดเพื่อเชื่อมต่อบอร์ด'}
          >
            <span className="status-dot" />
            <span className="status-text">{tel.pixhawkConnected ? 'เชื่อมต่อแล้ว' : 'ยังไม่เชื่อมต่อ'}</span>
            <ChevronDown size={14} />
          </button>
        </div>
      </header>

      {/*
        แถบ HUD — ข้อมูลการบินที่พับเก็บไม่ได้

        อยู่นอกตัวหน้า จึงเห็นเหมือนกันทุกหน้า รวมถึงหน้าตั้งค่าและ RTK
        ระบบเดิมข้อมูลชุดนี้มีเฉพาะหน้าสถานะ และซ่อนอยู่ในแผงที่พับได้
      */}
      <HudBar telemetry={tel.telemetry} />

      {currentPage === 'planner' && (
        <PlannerPage
          plan={plan}
          telemetry={tel.telemetry}
          pixhawkConnected={tel.pixhawkConnected}
          mapOffset={mapOffset}
          setMapOffset={setMapOffset}
          board={board}
          profile={profile}
        />
      )}

      {currentPage === 'delivery' && (
        <DeliveryPage
          telemetry={tel.telemetry}
          pixhawkConnected={tel.pixhawkConnected}
          mapOffset={mapOffset}
          board={board}
          profile={profile}
        />
      )}

      {currentPage === 'patrol' && (
        <PatrolPage
          telemetry={tel.telemetry}
          pixhawkConnected={tel.pixhawkConnected}
          mapOffset={mapOffset}
          board={board}
          profile={profile}
        />
      )}

      {currentPage === 'status' && (
        <StatusPage
          telemetry={tel.telemetry}
          pathHistory={tel.pathHistory}
          mapOffset={mapOffset}
          board={board}
          profile={profile}
        />
      )}

      {currentPage === 'rtk' && (
        <RtkPage
          telemetry={tel.telemetry}
          rtkStatus={tel.rtkStatus}
          setRtkStatus={tel.setRtkStatus}
          surveyStatus={tel.surveyStatus}
          setSurveyStatus={tel.setSurveyStatus}
          surveyProgress={tel.surveyProgress}
          availablePorts={availablePorts}
          onRefreshPorts={fetchPorts}
        />
      )}

      {currentPage === 'settings' && (
        <SettingsPage systemMessages={tel.systemMessages} pixhawkConnected={tel.pixhawkConnected} />
      )}

      <ConnectionModal
        open={showConnectionModal}
        onClose={() => setShowConnectionModal(false)}
        pixhawkConnected={tel.pixhawkConnected}
        onToggleConnection={togglePixhawkConnection}
        comPort={comPort}
        setComPort={setComPort}
        baudRate={baudRate}
        setBaudRate={setBaudRate}
        availablePorts={availablePorts}
        onRefreshPorts={fetchPorts}
      />

      <ConnectingModal info={connecting} onDismiss={() => setConnecting(null)} />

      <Toasts messages={tel.systemMessages} />

      <MissionProgressModal progress={tel.telemetry?.missionProgress} onCancel={() => api.cancelMission()} />
    </div>
  );
}

export default function AppWithErrorBoundary(props) {
  return (
    <ErrorBoundary>
      <App {...props} />
    </ErrorBoundary>
  );
}
