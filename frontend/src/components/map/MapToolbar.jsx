// ==========================================
// แถบเครื่องมือแผนที่ — ลอยอยู่มุมบนซ้ายของแผนที่
// ==========================================
//
// ทำไมย้ายออกมาจากแผงข้าง
// ----------------------
// เครื่องมือวาดเป็นสิ่งที่ต้องใช้ "ขณะมองแผนที่" ตลอดเวลา การให้มันอยู่ในแผงข้าง
// ที่ต้องเลื่อนหาทำให้ต้องสลับสายตาไปมา และบนมือถือแผงข้างบังแผนที่จนวาดไม่ได้
//
// การออกแบบ
// --------
//   · แถบเดียวเรียงไอคอน กดแล้วเปลี่ยนเครื่องมือทันที
//   · เครื่องมือที่มีตัวเลือกเพิ่ม (วาร์ป · แก้ไข · รูปแบบการวาด) จะกางแผงเล็ก
//     ออกมาใต้แถบ เฉพาะตอนที่เลือกเครื่องมือนั้นอยู่
//   · จอกว้าง: ไอคอน + ชื่อ  ·  จอแคบ: ไอคอนล้วน (ชื่ออยู่ใน title ให้กดค้างดู)
//     ทำให้แถบกว้างราว 240 px บนมือถือ ซึ่งไม่บังพื้นที่วาด
//   · พับเก็บได้ เหลือปุ่มเดียว สำหรับตอนที่อยากดูแผนที่โล่ง ๆ

import React, { useState } from 'react';
import {
  CheckCircle, ChevronDown, Circle, CornerUpLeft, Crosshair, Hand, Home,
  Map as MapIcon, MousePointer2, PenTool, Route, ShieldAlert,
  Square as SquareIcon, Trash2, X,
} from 'lucide-react';

/** เครื่องมือทั้งหมด — lock = ล็อกแผนที่ไม่ให้ลากตอนวาด */
const TOOLS = [
  { id: 'pan', label: 'เลื่อน', icon: Hand, lock: false },
  { id: 'edit', label: 'แก้ไข', icon: MousePointer2, lock: false },
  { id: 'line', label: 'เส้นตรง', icon: Route, lock: true },
  { id: 'polygon', label: 'พื้นที่', icon: SquareIcon, lock: true },
  { id: 'obstacle', label: 'เขตห้ามบิน', icon: ShieldAlert, lock: true },
  // เส้นทางกลับฐานที่วาดเอง — ใช้แทน RTL ซึ่งบินตรงกลับและอาจชนของระหว่างทาง
  { id: 'return', label: 'ทางกลับฐาน', icon: CornerUpLeft, lock: true },
  // จุดลงจอดจริง — คลิกเดียวจบ ไม่ต้องกดยืนยัน
  { id: 'station', label: 'จุดลงจอด', icon: Home, lock: true },
  { id: 'warp', label: 'ปรับแผนที่', icon: Crosshair, lock: false },
];

/**
 * รหัสต้องตรงกับที่ useShapeDrawing รอไว้เป๊ะ ๆ
 *
 * เคยตั้งเป็น 'free' เพราะอ่านแล้วเข้าใจง่ายกว่า แต่ตัววาดเช็ค
 * `polygonType === 'polygon'` ตอนปิดรูป  พอผู้ใช้กดเลือก "วาดอิสระ"
 * ค่าจะกลายเป็น 'free' แล้วการปิดรูปก็เงียบไปเลย — คลิกเก็บจุดได้
 * แต่กดจบแล้วไม่มีอะไรเกิดขึ้น กลายเป็น "วาดพื้นที่ไม่ได้"
 */
const SHAPES = [
  { id: 'polygon', label: 'วาดอิสระ', icon: PenTool },
  { id: 'rectangle', label: 'สี่เหลี่ยม', icon: SquareIcon },
  { id: 'circle', label: 'วงกลม', icon: Circle },
];

/** ตัวเลือกรูปแบบการวาด — ใช้ทั้งพื้นที่หลักและสิ่งกีดขวาง */
function ShapePicker({ label, color, value, onChange }) {
  return (
    <div className="maptool-pop">
      <div className="maptool-pop-title" style={{ color }}>{label}</div>
      <div className="maptool-pop-row">
        {SHAPES.map(({ id, label: t, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={`maptool-chip${value === id ? ' is-on' : ''}`}
            onClick={() => onChange(id)}
          >
            <Icon size={12} /> {t}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MapToolbar({
  toolMode, setToolMode,
  polygonType, setPolygonType,
  obstacleType, setObstacleType,
  setIsMapLocked,
  selectedShape, setSelectedShape,
  onDeleteShape,
  onResetOffset,
}) {
  const [open, setOpen] = useState(true);

  const pick = (mode, lock) => {
    setToolMode(mode);
    if (mode !== 'edit') setSelectedShape(null);
    setIsMapLocked(lock);
  };

  const active = TOOLS.find((t) => t.id === toolMode) || TOOLS[0];
  const ActiveIcon = active.icon;

  return (
    <div className="maptool">
      <div className="maptool-bar">
        <button
          type="button"
          className="maptool-toggle"
          onClick={() => setOpen((v) => !v)}
          title={open ? 'พับเครื่องมือ' : 'กางเครื่องมือ'}
          aria-expanded={open}
        >
          {open ? <MapIcon size={13} /> : <ActiveIcon size={13} />}
          <ChevronDown size={11} className={`maptool-chevron${open ? ' is-open' : ''}`} />
        </button>

        {open && TOOLS.map(({ id, label, icon: Icon, lock }) => (
          <button
            key={id}
            type="button"
            className={`maptool-btn${toolMode === id ? ' is-on' : ''}`}
            onClick={() => pick(id, lock)}
            title={label}
          >
            <Icon size={13} />
            <span className="maptool-label">{label}</span>
          </button>
        ))}
      </div>

      {open && toolMode === 'polygon' && (
        <ShapePicker
          label="รูปแบบการวาดพื้นที่" color="var(--accent-green)"
          value={polygonType} onChange={setPolygonType}
        />
      )}
      {open && toolMode === 'obstacle' && (
        <ShapePicker
          label="รูปแบบการวาดสิ่งกีดขวาง" color="var(--accent-red)"
          value={obstacleType} onChange={setObstacleType}
        />
      )}

      {open && toolMode === 'warp' && (
        <div className="maptool-pop">
          <div className="maptool-pop-title" style={{ color: 'var(--accent-red)' }}>
            ลากเป้าสีแดงให้ตรงกับความจริง
          </div>
          <div className="maptool-pop-row">
            <button type="button" className="maptool-chip is-on" onClick={() => setToolMode('pan')}>
              <CheckCircle size={13} /> ยืนยัน
            </button>
            <button
              type="button"
              className="maptool-chip"
              onClick={() => { onResetOffset(); setToolMode('pan'); }}
            >
              <X size={13} /> รีเซ็ต
            </button>
          </div>
        </div>
      )}

      {open && toolMode === 'edit' && (
        <div className="maptool-pop">
          {selectedShape ? (
            <>
              <div className="maptool-pop-title" style={{ color: 'var(--accent-yellow)' }}>
                {selectedShape.type === 'polygon' ? 'พื้นที่หลัก'
                  : selectedShape.type === 'line' ? 'เส้นทาง'
                    : `สิ่งกีดขวาง #${selectedShape.index + 1}`}
              </div>
              <div className="maptool-pop-hint">
                ลากจุดขาวเพื่อดัดรูป · ลากจุดเหลืองเพื่อขยับทั้งรูป
              </div>
              <div className="maptool-pop-row">
                <button type="button" className="maptool-chip is-danger" onClick={onDeleteShape}>
                  <Trash2 size={13} /> ลบรูปนี้
                </button>
              </div>
            </>
          ) : (
            <div className="maptool-pop-hint">คลิกรูปทรงบนแผนที่เพื่อแก้ไข</div>
          )}
        </div>
      )}
    </div>
  );
}

export default MapToolbar;
