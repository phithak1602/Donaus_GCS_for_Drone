// ==========================================
// โครงพื้นที่ทำงาน — แผนที่ + แผงข้าง (ใช้ร่วมกันทุกหน้าที่มีแผนที่)
// ==========================================
//
// ทำไมต้องมีตัวนี้
// -------------
// เดิมสองหน้าที่มีแผนที่ใช้โครงคนละแบบ
//   หน้าสถานะ    การ์ดลอยสองคอลัมน์ซ้าย-ขวา พับเก็บได้ ย่อด้วย transform: scale
//   หน้าวางแผน   แผงลอยชิดขวา พับได้คนละกลไก
// ทั้งที่ทำงานคล้ายกันคือ "ดูแผนที่ + อ่าน/แก้ค่าข้างแผนที่"
// ผู้ใช้ต้องเรียนรู้สองแบบ และเราต้องดูแลโค้ดสองชุด
//
// บนมือถือของเดิมแย่กว่านั้น: ย่อการ์ดด้วย transform: scale(0.68) ซึ่ง
//   · ตัวอักษรเบลอ เพราะถูกย่อหลังเรนเดอร์แล้ว
//   · เป้ากดเล็กลงตามไปด้วย เหลือจริงไม่ถึง 30 px กดพลาดตลอด
//   · กล่องยังกินพื้นที่คลิกเท่าขนาดเดิม ทับแผนที่ทั้งที่มองไม่เห็นอะไร
//
// ตัวนี้ใช้โครงเดียวทั้งสองหน้า และบนมือถือกลายเป็น "แผ่นเลื่อนขึ้นจากล่าง"
// (bottom sheet) แบบที่แอปมือถือทั่วไปใช้ — ลดขนาดจริงด้วยการเปลี่ยนความสูง
// ไม่ใช่ย่อภาพ ตัวอักษรจึงคมและเป้ากดยังเต็มขนาด
//
// ---- แผ่นเลื่อน: ลากปรับความสูงได้อิสระ ----
//
// ของเดิมกดหัวแผงแล้ววนสามระดับ (พับ -> ครึ่ง -> เต็ม -> พับ) ซึ่งมีปัญหาคือ
//   · อยากได้ 60% ก็ทำไม่ได้ ต้องเลือกจาก 3 ค่าที่ตั้งไว้
//   · กดผิดทีต้องวนอีกสองครั้งกว่าจะกลับมา
//   · ไม่มีอะไรบอกว่ามันลากได้ ทั้งที่หน้าตาเป็น bottom sheet
//
// ตอนนี้ลากขีดจับได้เลย ปล่อยแล้วดูดเข้าระดับที่ใกล้ที่สุด (พับ/ครึ่ง/เต็ม)
// ถ้าแตะเฉย ๆ ไม่ได้ลาก ก็ยังวนระดับให้เหมือนเดิม — คนที่ชินของเดิมไม่ต้องเรียนใหม่
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

/** ความสูงของแผ่นตอนพับ ต้องตรงกับ --sheet-peek ใน index.css */
const PEEK_PX = 52;

/** ลากน้อยกว่านี้ถือว่า "แตะ" ไม่ใช่ "ลาก" */
const TAP_SLOP_PX = 6;

const isNarrow = () => typeof window !== 'undefined' && window.innerWidth <= 900;

/**
 * ระดับที่แผ่นจะดูดเข้าเมื่อปล่อยมือ (สัดส่วนของพื้นที่ทำงาน)
 *
 * ต้องเหลือที่ให้เห็นแผนที่เสมอ แม้ตอนกางเต็มที่ — ไม่งั้นผู้ใช้ลากเส้นทาง
 * ไม่ได้เพราะแผ่นบังหมด แล้วต้องหุบลงไปดูทีละครั้ง
 */
const SNAP_RATIOS = [0, 0.52, 0.88];

/**
 * @param {React.ReactNode} map          เนื้อหาแผนที่ (MapContainer + ของที่ลอยบนแผนที่)
 * @param {string} title                 ชื่อแผงข้าง
 * @param {React.ReactNode} [icon]       ไอคอนนำหน้าชื่อแผง
 * @param {React.ReactNode} [summary]    ข้อความสรุปบนหัวแผง (เห็นตอนแผ่นพับบนมือถือ)
 * @param {React.ReactNode} children     เนื้อในแผง
 * @param {React.ReactNode} [footer]     ปุ่มที่ตรึงไว้ท้ายแผง
 * @param {string} [storageKey]          จำสถานะพับ/กางไว้ในเครื่อง
 */
export function WorkArea({
  map, title, icon, summary, children, footer, storageKey,
}) {
  // ---- เดสก์ท็อป: เปิด/ปิดแผง ----
  const [open, setOpen] = useState(() => {
    if (!storageKey) return true;
    try { return window.localStorage.getItem(`${storageKey}.open`) !== '0'; } catch (e) { return true; }
  });
  const toggleOpen = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (storageKey) {
        try { window.localStorage.setItem(`${storageKey}.open`, next ? '1' : '0'); } catch (e) { /* โหมดส่วนตัวเขียนไม่ได้ */ }
      }
      return next;
    });
  }, [storageKey]);

  const [narrow, setNarrow] = useState(isNarrow);
  useEffect(() => {
    const onResize = () => setNarrow(isNarrow());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /*
    ความสูงของแผ่น (px)

    เก็บเป็น px ไม่ใช่ % เพราะระหว่างลากต้องคำนวณจากระยะนิ้วที่ขยับเป็น px
    การแปลงไป-กลับทุกเฟรมทำให้ค่าเพี้ยนสะสมและแผ่นไหลตามนิ้วไม่ตรง
  */
  const [sheetH, setSheetH] = useState(null);
  const [dragging, setDragging] = useState(false);
  const panelRef = useRef(null);
  const dragRef = useRef(null);

  /** ความสูงของพื้นที่ทำงาน ใช้คิดระดับที่จะดูดเข้า */
  const areaHeight = useCallback(() => {
    const el = panelRef.current?.parentElement;
    return el ? el.clientHeight : (typeof window !== 'undefined' ? window.innerHeight : 800);
  }, []);

  /** ระดับที่ดูดเข้าได้ เรียงจากต่ำไปสูง (px) */
  const snapPoints = useCallback(() => {
    const h = areaHeight();
    return SNAP_RATIOS.map((r) => (r === 0 ? PEEK_PX : Math.round(h * r)));
  }, [areaHeight]);

  const clampH = useCallback((h) => {
    const pts = snapPoints();
    return Math.min(pts[pts.length - 1], Math.max(PEEK_PX, h));
  }, [snapPoints]);

  /** เริ่มต้นที่ระดับกลาง และคำนวณใหม่เมื่อหน้าจอเปลี่ยนขนาด/หมุนจอ */
  useEffect(() => {
    if (!narrow) return undefined;
    const fit = () => setSheetH((prev) => (prev == null ? snapPoints()[1] : clampH(prev)));
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
    };
  }, [narrow, snapPoints, clampH]);

  const cycleSheet = useCallback(() => {
    const pts = snapPoints();
    setSheetH((prev) => {
      const cur = prev ?? pts[1];
      // หาระดับถัดไปที่สูงกว่าปัจจุบันชัดเจน ถ้าไม่มีแล้วก็วนกลับไปพับ
      const next = pts.find((p) => p > cur + 4);
      return next ?? pts[0];
    });
  }, [snapPoints]);

  // ---- ลากปรับความสูง ----
  const onPointerDown = useCallback((e) => {
    if (!narrow) return;
    // ปุ่มในหัวแผงต้องกดได้ตามปกติ ไม่ใช่กลายเป็นจุดเริ่มลาก
    if (e.target.closest('button')) return;
    const pts = snapPoints();
    dragRef.current = {
      id: e.pointerId,
      startY: e.clientY,
      startH: sheetH ?? pts[1],
      moved: 0,
    };
    setDragging(true);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* บางเบราว์เซอร์ไม่รองรับ */ }
  }, [narrow, sheetH, snapPoints]);

  const onPointerMove = useCallback((e) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    // ลากขึ้น = ค่า clientY ลดลง = แผ่นสูงขึ้น
    const dy = d.startY - e.clientY;
    d.moved = Math.max(d.moved, Math.abs(dy));
    setSheetH(clampH(d.startH + dy));
  }, [clampH]);

  const endDrag = useCallback((e) => {
    const d = dragRef.current;
    if (!d || (e && d.id !== e.pointerId)) return;
    dragRef.current = null;
    setDragging(false);

    /*
      แตะเฉย ๆ = วนระดับเหมือนของเดิม
      ลากจริง = ดูดเข้าระดับที่ใกล้ที่สุด

      ต้องแยกสองอย่างนี้ ไม่งั้นการแตะเพื่อเปิดแผ่นจะกลายเป็นลากระยะ 0
      แล้วดูดกลับที่เดิม ผู้ใช้จะรู้สึกว่ากดแล้วไม่มีอะไรเกิดขึ้น
    */
    if (d.moved < TAP_SLOP_PX) {
      cycleSheet();
      return;
    }
    setSheetH((cur) => {
      const pts = snapPoints();
      const h = cur ?? pts[1];
      return pts.reduce((best, p) => (Math.abs(p - h) < Math.abs(best - h) ? p : best), pts[0]);
    });
  }, [cycleSheet, snapPoints]);

  const showPanel = narrow || open;
  const peeking = narrow && sheetH != null && sheetH <= PEEK_PX + 4;
  const expanded = narrow && sheetH != null && sheetH >= snapPoints()[2] - 4;

  const panelStyle = narrow && sheetH != null
    ? { height: `${sheetH}px`, transition: dragging ? 'none' : undefined }
    : undefined;

  return (
    <div className="workspace">
      <div className="workspace-map">
        {map}
        {!narrow && !open && (
          <button type="button" className="panel-reopen" onClick={toggleOpen} title="เปิดแผงเครื่องมือ">
            <ChevronDown size={20} style={{ transform: 'rotate(90deg)' }} />
          </button>
        )}
      </div>

      {showPanel && (
        <aside
          ref={panelRef}
          className={`side-panel${peeking ? ' is-peek' : ''}${dragging ? ' is-dragging' : ''}`}
          style={panelStyle}
        >
          {/*
            หัวแผงบนมือถือเป็นทั้งขีดจับลากและปุ่มวนระดับ

            ใช้ pointer events ตัวเดียวคุมทั้งสองอย่าง เพราะ touch กับ mouse
            ให้ลำดับ event ต่างกัน ถ้าแยกเขียนจะได้พฤติกรรมไม่เหมือนกัน
            ระหว่างมือถือกับไอแพดที่ต่อเมาส์
          */}
          <div
            className="side-panel-head"
            onPointerDown={narrow ? onPointerDown : undefined}
            onPointerMove={narrow ? onPointerMove : undefined}
            onPointerUp={narrow ? endDrag : undefined}
            onPointerCancel={narrow ? endDrag : undefined}
            role={narrow ? 'slider' : undefined}
            tabIndex={narrow ? 0 : undefined}
            aria-label={narrow ? `${title} — ลากขึ้นลงเพื่อปรับขนาดแผง` : undefined}
            aria-valuemin={narrow ? PEEK_PX : undefined}
            aria-valuemax={narrow ? Math.round(areaHeight() * SNAP_RATIOS[2]) : undefined}
            aria-valuenow={narrow && sheetH != null ? Math.round(sheetH) : undefined}
            onKeyDown={narrow ? (e) => {
              // คีย์บอร์ดต้องปรับได้ด้วย ไม่งั้นแผ่นนี้ใช้ได้เฉพาะคนที่มีนิ้ว
              if (e.key === 'ArrowUp') { e.preventDefault(); setSheetH((h) => clampH((h ?? 0) + 40)); }
              else if (e.key === 'ArrowDown') { e.preventDefault(); setSheetH((h) => clampH((h ?? 0) - 40)); }
              else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cycleSheet(); }
            } : undefined}
          >
            <span className="side-panel-title">
              {icon}
              {title}
            </span>
            {summary != null && <span className="fold-summary">{summary}</span>}
            <span className="side-panel-head-right">
              {narrow ? (
                expanded
                  ? <ChevronDown size={18} color="var(--text-muted)" />
                  : <ChevronUp size={18} color="var(--text-muted)" />
              ) : (
                <button type="button" className="icon-btn" onClick={toggleOpen} title="ซ่อนแผง">
                  <X size={18} />
                </button>
              )}
            </span>
          </div>

          <div className="side-panel-body">{children}</div>

          {footer && <div className="side-panel-foot">{footer}</div>}
        </aside>
      )}
    </div>
  );
}

export default WorkArea;
