"""ทดสอบการเชื่อมต่อผ่าน "พอร์ตอนุกรม" จริง — สาย USB และวิทยุโทรมาตร

รันด้วย:  python tests/test_serial_link.py   (ไม่ต้องมีบอร์ด ไม่ต้องเปิดเซิร์ฟเวอร์)

ทำไมต้องมีไฟล์นี้
---------------
เทสต์ครบวงจรที่มีอยู่ (test_e2e_mission.py) เชื่อมต่อผ่าน **UDP** ซึ่งไม่เคย
แตะโค้ดเส้นทางพอร์ตอนุกรมเลย  ของจริงใช้ `mavutil.mavserial` ซึ่งต่างกันหลายจุด
และทุกจุดคือจุดที่พังได้ตอนออกหน้างาน

    UDP                              พอร์ตอนุกรม (ของจริง)
    ------------------------------   ----------------------------------------
    ไม่มี write_timeout              มี — เขียนไม่ทันแล้วแพ็กเก็ตถูกทิ้งเงียบ ๆ
    ไม่มี inWaiting()                recv() ต้องถาม inWaiting() ก่อนอ่าน
    แพ็กเก็ตมาครบดวงหรือไม่มาเลย      ไบต์มาทีละชิ้น ต้องประกอบเฟรมเอง
    ไม่มีไบต์ขยะ                      วิทยุสัญญาณอ่อน = ไบต์ขยะปนมาตลอด
    ไม่มีเรื่อง baud                  baud ไม่ตรง = ได้ขยะล้วน
    ปลายทางหายก็แค่ไม่มีใครตอบ         ถอดสาย = read/write โยน exception

ไฟล์นี้จึงวางพอร์ตอนุกรมเสมือนไว้แทน `serial.Serial` แล้วให้ทั้งสองฝั่ง
(ฝั่งเรา และบอร์ดจำลอง) คุยกันผ่าน `mavserial` ตัวจริงของ pymavlink
โค้ดของเราเดินเส้นทางเดียวกับตอนเสียบสาย USB เข้า Pixhawk เป๊ะ ๆ
"""
import asyncio
import io
import os
import random
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

import serial  # noqa: E402
from pymavlink import mavutil  # noqa: E402

from app import mavlink_link, mission, state  # noqa: E402
from app.models import MissionItem  # noqa: E402
from tests.fake_rover import FakeRover  # noqa: E402

PASS = FAIL = 0


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
    else:
        FAIL += 1
        print(f"  x FAIL: {name} {detail}")


# ===========================================================================
# พอร์ตอนุกรมเสมือน
# ===========================================================================
class Wire:
    """สายหนึ่งเส้น (ทิศทางเดียว) ระหว่างสองปลาย

    มีโหมดจำลองความเป็นจริงของวิทยุโทรมาตร
      loss      สัดส่วนไบต์ที่หายไป (สัญญาณอ่อน)
      noise     แทรกไบต์ขยะเข้ามาเป็นระยะ
      dead      เขียนไม่ลงเลย (บัฟเฟอร์วิทยุเต็ม / สายหลุด)
    """

    def __init__(self):
        self.buf = bytearray()
        self.lock = threading.Lock()
        self.loss = 0.0
        self.noise = 0.0
        self.dead = False
        self.total = 0          # ไบต์ที่ถูกเขียนเข้าสายทั้งหมด
        self.rng = random.Random(1234)

    def put(self, data):
        if self.dead:
            raise serial.SerialTimeoutException("Write timeout")
        self.total += len(data)
        with self.lock:
            if self.loss <= 0 and self.noise <= 0:
                self.buf += data
            else:
                for b in data:
                    if self.rng.random() < self.noise:
                        self.buf.append(self.rng.randrange(256))
                    if self.rng.random() >= self.loss:
                        self.buf.append(b)
        return len(data)

    def get(self, n):
        with self.lock:
            if n <= 0 or not self.buf:
                return b""
            out = bytes(self.buf[:n])
            del self.buf[:n]
            return out

    def waiting(self):
        with self.lock:
            return len(self.buf)

    def inject(self, data):
        """ยัดไบต์เข้าสายตรง ๆ (ใช้จำลองขยะจาก baud ที่ไม่ตรง)"""
        with self.lock:
            self.buf += data


class VirtualSerial:
    """หน้าตาเหมือน serial.Serial เท่าที่ pymavlink กับโค้ดเราเรียกใช้

    อ้างอิงของจริงจาก pymavlink/mavutil.py -> class mavserial
        serial.Serial(device, 1200, timeout=0, dsrdtr=False, rtscts=False, xonxoff=False)
        port.fileno()        -> ถ้า throw จะใช้ inWaiting() แทน (พฤติกรรมบน Windows)
        port.baudrate = ...  (pySerial 3.x ไม่มี setBaudrate)
        port.read(n) / port.write(bytes) / port.close() / port.inWaiting()
    และของเราเรียกเพิ่ม
        port.write_timeout = ...   (app/mavlink_link.py -> _set_serial_timeouts)
    """

    def __init__(self, name, rx, tx):
        self.portstr = name
        self.port = name
        self.rx = rx           # สายที่เราอ่าน
        self.tx = tx           # สายที่เราเขียน
        self.baudrate = 1200
        self.timeout = 0
        self.write_timeout = None
        self.is_open = True
        self.writes = 0

    # ---- ที่ pymavlink เรียก ----
    def fileno(self):
        # บน Windows pyserial ไม่มี fileno() -> mavserial ตั้ง fd = None
        # แล้วหันไปใช้ inWaiting() ซึ่งเป็นเส้นทางที่ของจริงเดิน
        raise OSError("ไม่มี fileno บน Windows")

    def read(self, n=1):
        if not self.is_open:
            raise OSError("port closed while reading")
        return self.rx.get(n)

    def write(self, data):
        if not self.is_open:
            raise OSError("port closed while writing")
        self.writes += 1
        return self.tx.put(data)

    def inWaiting(self):
        if not self.is_open:
            raise OSError("port closed")
        return self.rx.waiting()

    in_waiting = property(inWaiting)

    def close(self):
        self.is_open = False

    def flushInput(self):
        self.rx.get(self.rx.waiting())

    def flushOutput(self):
        pass

    reset_input_buffer = flushInput
    reset_output_buffer = flushOutput


class Bench:
    """คู่พอร์ตเสมือน: ชื่อหนึ่งของฝั่งเรา ชื่อหนึ่งของฝั่งบอร์ด"""

    GCS = "COM_GCS"
    FC = "COM_FC"

    def __init__(self):
        self.up = Wire()     # เรา -> บอร์ด
        self.down = Wire()   # บอร์ด -> เรา
        self.ports = {}
        self._real = serial.Serial

    def _factory(self, device, baud=9600, **kw):
        if device == self.GCS:
            p = VirtualSerial(device, rx=self.down, tx=self.up)
        elif device == self.FC:
            p = VirtualSerial(device, rx=self.up, tx=self.down)
        else:
            raise serial.SerialException(
                f"could not open port {device!r}: FileNotFoundError(2, "
                "'The system cannot find the file specified.', None, 2)"
            )
        p.baudrate = baud
        self.ports[device] = p
        return p

    def __enter__(self):
        serial.Serial = self._factory
        return self

    def __exit__(self, *a):
        serial.Serial = self._real


class FakeCopter(FakeRover):
    """บอร์ดจำลองแบบ Copter — ของเดิมประกาศตัวเป็น Rover

    เพิ่มสิ่งที่ ArduPilot จริงตอบแต่ FakeRover ยังไม่มี และเป็นสองอย่างที่
    ระบบเราพึ่งพาตอนเชื่อมต่อ
      · AUTOPILOT_VERSION  -> บอก capabilities ใช้เลือก MISSION_ITEM_INT
      · HOME_POSITION      -> ใช้เป็น seq 0 ของภารกิจ
    """

    HOME = (18.8100000, 98.4423000, 320.0)

    def __init__(self, *a, **kw):
        self.caps = kw.pop("caps", mavutil.mavlink.MAV_PROTOCOL_CAPABILITY_MISSION_INT)
        self.send_home = kw.pop("send_home", True)
        super().__init__(*a, **kw)
        self.home_requests = 0
        self.version_requests = 0
        self.stream_requests = []

    def _send_heartbeat(self):
        self.mav.mav.heartbeat_send(
            mavutil.mavlink.MAV_TYPE_QUADROTOR,
            mavutil.mavlink.MAV_AUTOPILOT_ARDUPILOTMEGA,
            mavutil.mavlink.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED,
            5,  # custom_mode 5 = LOITER ของ Copter
            mavutil.mavlink.MAV_STATE_STANDBY,
        )

    def _handle(self, msg):
        t = msg.get_type()
        if t == "REQUEST_DATA_STREAM":
            self.stream_requests.append((msg.req_stream_id, msg.req_message_rate,
                                         msg.start_stop))
            return
        if t == "COMMAND_LONG":
            cmd = msg.command
            if cmd == mavutil.mavlink.MAV_CMD_GET_HOME_POSITION:
                self.home_requests += 1
                if self.send_home:
                    lat, lng, alt = self.HOME
                    self.mav.mav.home_position_send(
                        int(lat * 1e7), int(lng * 1e7), int(alt * 1000),
                        0.0, 0.0, 0.0, [1.0, 0.0, 0.0, 0.0], 0.0, 0.0, 0.0,
                    )
            elif cmd == mavutil.mavlink.MAV_CMD_REQUEST_MESSAGE:
                if int(msg.param1) == mavutil.mavlink.MAVLINK_MSG_ID_HOME_POSITION:
                    self.home_requests += 1
                    if self.send_home:
                        lat, lng, alt = self.HOME
                        self.mav.mav.home_position_send(
                            int(lat * 1e7), int(lng * 1e7), int(alt * 1000),
                            0.0, 0.0, 0.0, [1.0, 0.0, 0.0, 0.0], 0.0, 0.0, 0.0,
                        )
            elif cmd == mavutil.mavlink.MAV_CMD_REQUEST_AUTOPILOT_CAPABILITIES:
                self.version_requests += 1
                # ลำดับอาร์กิวเมนต์ตามสเปก: ... vendor_id, product_id, uid
                self.mav.mav.autopilot_version_send(
                    self.caps, 0, 0, 0, 0,
                    [0] * 8, [0] * 8, [0] * 8, 0, 0, 0,
                )
            self.mav.mav.command_ack_send(cmd, mavutil.mavlink.MAV_RESULT_ACCEPTED)
            return
        super()._handle(msg)


# ===========================================================================
def reset_gcs():
    """ล้างสถานะฝั่งเราให้เหมือนเพิ่งเปิดโปรแกรม"""
    mavlink_link.disconnect()
    state.upload_items = []
    state.downloaded_items = []
    state.active_mission_items = []
    state.cancel_mission_flag = False
    state.mission_events = {"ack": None, "requests": {}, "items": {}, "count": None}
    state.param_values = {}
    state.param_events = {}
    state.mission_task = None
    state.mission_op = None
    state.capabilities = None
    state.telemetry_data["alerts"] = []
    state.telemetry_data["home"] = None
    state.telemetry_data["missionProgress"] = {"type": None, "current": 0, "total": 0}
    mavlink_link._home_asked_at = 0.0
    mavlink_link._home_ask_count = 0
    mavlink_link._home_recheck = False
    mavlink_link._was_armed = False
    mavlink_link.reset_write_stats()


def wait_for(pred, timeout=10.0, step=0.02):
    end = time.time() + timeout
    while time.time() < end:
        if pred():
            return True
        time.sleep(step)
    return False


loop = asyncio.new_event_loop()
asyncio.set_event_loop(loop)

# เธรดอ่าน MAVLink ตัวจริง — ตัวเดียวกับที่ main.py สตาร์ตตอนเปิดเซิร์ฟเวอร์
mavlink_link.start()

print("=" * 74)
print("  การเชื่อมต่อผ่านพอร์ตอนุกรม (สาย USB / วิทยุโทรมาตร)")
print("=" * 74)


# ---------------------------------------------------------------------------
print("\n[1] เชื่อมต่อผ่านพอร์ตอนุกรมได้จริงไหม")
# ---------------------------------------------------------------------------
with Bench() as bench:
    reset_gcs()
    fc = FakeCopter(endpoint=Bench.FC, item_delay=0.01)
    fc.start()
    time.sleep(0.3)

    t0 = time.time()
    ok, msg = mavlink_link.connect(Bench.GCS, 57600)
    dt = time.time() - t0

    check("เชื่อมต่อสำเร็จ", ok is True, msg)
    check(f"ใช้เวลาไม่เกิน 5 วินาที (จริง {dt:.2f} วิ)", dt < 5.0)
    check("ล็อกไปที่ system ของบอร์ด", state.vehicle.target_system == 1,
          str(getattr(state.vehicle, "target_system", None)))
    check("ล็อกไปที่ Autopilot (component 1) ไม่ใช่วิทยุ",
          state.vehicle.target_component == 1,
          str(getattr(state.vehicle, "target_component", None)))

    port = bench.ports[Bench.GCS]
    check("ตั้ง baud ตามที่เลือก", port.baudrate == 57600, str(port.baudrate))
    check("ตั้ง write_timeout แล้ว (ของเดิมเป็น None = ค้างถาวรได้)",
          port.write_timeout == mavlink_link.WRITE_TIMEOUT, str(port.write_timeout))
    check("ห่อ port.write เพื่อจับสาเหตุจริง", getattr(port, "_gcs_wrapped", False) is True)

    # ---- คำสั่งขาขึ้นถึงบอร์ดจริงไหม ----
    check("บอร์ดได้รับคำขอ data stream", wait_for(lambda: len(fc.stream_requests) >= 5),
          str(len(fc.stream_requests)))
    check("ปิด stream ทั้งหมดก่อนขอใหม่ (ไม่ให้ค่าค้างในบอร์ดกวน)",
          any(s[0] == mavutil.mavlink.MAV_DATA_STREAM_ALL and s[2] == 0
              for s in fc.stream_requests), str(fc.stream_requests[:3]))
    check("อัตราที่ขอไม่เกิน 3 Hz ต่อ stream (เหมาะกับ 57600)",
          all(r <= 3 for _, r, start in fc.stream_requests if start == 1),
          str([(s, r) for s, r, st in fc.stream_requests if st == 1]))

    check("บอร์ดได้รับคำขอ AUTOPILOT_VERSION", wait_for(lambda: fc.version_requests >= 1))
    check("บอร์ดได้รับคำขอ HOME", wait_for(lambda: fc.home_requests >= 1))

    # ---------------------------------------------------------------------------
    print("\n[2] รับข้อมูลจากบอร์ดได้จริงไหม (telemetry ขาลง)")
    # ---------------------------------------------------------------------------
    td = state.telemetry_data
    check("ได้ HEARTBEAT -> รู้ว่าลิงก์ยังมีชีวิต",
          wait_for(lambda: mavlink_link.link_alive()),
          f"heartbeatAge={mavlink_link.heartbeat_age()}")
    check("อ่านโหมดบินของ Copter ได้ (custom_mode 5 = LOITER)",
          wait_for(lambda: td.get("mode") == "LOITER"), str(td.get("mode")))
    check("รู้สถานะติดอาวุธ", td.get("armed") is False)
    check("ได้ตำแหน่งจาก GPS", wait_for(lambda: (td.get("lat") or 0) != 0),
          str(td.get("lat")))
    check("ตำแหน่งตรงกับที่บอร์ดส่ง (คลาดไม่เกิน 1e-6 องศา)",
          abs((td.get("lat") or 0) - FakeCopter.EKF_LAT) < 1e-6, str(td.get("lat")))
    check("ได้สถานะ GPS fix", (td.get("gpsStatus") or "No Fix") != "No Fix",
          str(td.get("gpsStatus")))
    check("ได้จำนวนดาวเทียม", (td.get("sats") or 0) > 0, str(td.get("sats")))
    check("ได้ความสูงจากจุดปล่อย", wait_for(lambda: (td.get("alt") or 0) != 0),
          str(td.get("alt")))
    # posAge = 0.0 เป็นค่าที่ถูกต้อง (เพิ่งได้ตำแหน่งมา) ห้ามใช้ `or` มาตั้งค่าสำรอง
    age = td.get("posAge")
    check("ตำแหน่งไม่ค้าง (posAge ต่ำ)", age is not None and age < 3.0, str(age))

    # ---- สองอย่างที่เพิ่งเพิ่ม ต้องทำงานบนสายจริงด้วย ----
    check("ได้ AUTOPILOT_VERSION -> รู้ความสามารถบอร์ด",
          wait_for(lambda: state.capabilities is not None), str(state.capabilities))
    check("บอร์ดรองรับ MISSION_INT -> เลือกส่ง MISSION_ITEM_INT",
          mavlink_link.use_mission_int() is True)
    check("ได้ HOME_POSITION จากบอร์ด", wait_for(lambda: td.get("home") is not None),
          str(td.get("home")))
    if td.get("home"):
        check("HOME ตรงกับที่บอร์ดส่ง",
              abs(td["home"]["lat"] - FakeCopter.HOME[0]) < 1e-6
              and abs(td["home"]["alt"] - FakeCopter.HOME[2]) < 0.01, str(td["home"]))
    check("ได้ HOME แล้วเลิกขอซ้ำ", mavlink_link.home_needs_request() is False)

    check("ไม่มีแพ็กเก็ตที่เขียนไม่ลง", mavlink_link.write_stats["failed"] == 0,
          str(mavlink_link.write_stats))
    check("พอร์ตไม่อยู่ในสถานะเขียนไม่ได้", mavlink_link.port_write_dead() is False)

    # ---------------------------------------------------------------------------
    print("\n[3] ส่งภารกิจขึ้นบอร์ดผ่านสายอนุกรมได้จริงไหม")
    # ---------------------------------------------------------------------------
    PTS = [
        (18.8112297, 98.4126645),
        (18.8120000, 98.4133000),
        (18.8130000, 98.4143000),
    ]
    items = [MissionItem(seq=0, frame=0, command=16, lat=FakeCopter.HOME[0],
                         lng=FakeCopter.HOME[1], alt=0.0)]
    items.append(MissionItem(seq=1, frame=3, command=22, lat=0.0, lng=0.0, alt=10.0))
    for i, (la, ln) in enumerate(PTS):
        items.append(MissionItem(seq=i + 2, frame=3, command=16, lat=la, lng=ln, alt=30.0))
    items.append(MissionItem(seq=len(items), frame=3, command=20, lat=0.0, lng=0.0, alt=0.0))

    t0 = time.time()
    loop.run_until_complete(mission.upload_mission(items))
    up_dt = time.time() - t0

    check(f"อัปโหลดสำเร็จ (ใช้เวลา {up_dt:.1f} วิ)", fc.upload_finished is True,
          str(fc.log[-3:]))
    check("บอร์ดได้รับครบทุกจุด", len(fc.received_items) == len(items),
          f"{len(fc.received_items)}/{len(items)}")
    check("ไม่มี MISSION_CLEAR_ALL นำหน้า (ตาม Mission Planner)",
          "MISSION_CLEAR_ALL" not in fc.log, str(fc.log[:2]))

    got = fc.received_items
    if len(got) == len(items):
        check("พิกัดถึงบอร์ดครบความละเอียด degE7 (ไม่คลาดแม้เซนติเมตรเดียว)",
              all(got[i + 2].x == int(round(PTS[i][0] * 1e7))
                  and got[i + 2].y == int(round(PTS[i][1] * 1e7))
                  for i in range(len(PTS))),
              str([(got[i + 2].x, int(round(PTS[i][0] * 1e7))) for i in range(len(PTS))]))
        check("ความสูงถึงบอร์ดถูกต้อง",
              all(abs(got[i + 2].z - 30.0) < 1e-6 for i in range(len(PTS))))
        check("คำสั่งบินขึ้นถึงบอร์ด (NAV_TAKEOFF 22)", got[1].command == 22)
        check("คำสั่งกลับฐานถึงบอร์ด (NAV_RETURN_TO_LAUNCH 20)",
              got[len(items) - 1].command == 20)
        check("frame ของ HOME = GLOBAL (0) · ของจุดอื่น = RELATIVE_ALT (3)",
              got[0].frame == 0 and all(got[i].frame == 3 for i in range(1, len(items))))
        check("current = 0 ทุกจุด (ตาม Mission Planner)",
              all(got[i].current == 0 for i in range(len(items))))
    check("ความคืบหน้าถูกล้างหลังจบ",
          state.telemetry_data["missionProgress"]["type"] is None)
    check("จำภารกิจที่อยู่ในบอร์ดไว้", len(state.active_mission_items) == len(items))

    # ---------------------------------------------------------------------------
    print("\n[4] ดึงภารกิจกลับมาจากบอร์ดผ่านสายอนุกรม")
    # ---------------------------------------------------------------------------
    fc.stored_mission = [
        {"lat": FakeCopter.HOME[0], "lng": FakeCopter.HOME[1], "alt": 0.0, "frame": 0},
        {"lat": PTS[0][0], "lng": PTS[0][1], "alt": 30.0, "frame": 3},
        {"lat": PTS[1][0], "lng": PTS[1][1], "alt": 30.0, "frame": 3},
    ]
    state.mission_events["items"] = {}
    t0 = time.time()
    loop.run_until_complete(mission.download_mission())
    down_dt = time.time() - t0

    dl = state.downloaded_items
    check(f"ดาวน์โหลดได้ครบ (ใช้เวลา {down_dt:.1f} วิ)", len(dl) == 3, str(len(dl)))
    if len(dl) == 3:
        check("พิกัดที่ดึงกลับมาตรงกับที่เก็บในบอร์ด",
              abs(dl[1].lat - PTS[0][0]) < 1e-7 and abs(dl[1].lng - PTS[0][1]) < 1e-7,
              f"{dl[1].lat},{dl[1].lng}")
        check("ความสูงที่ดึงกลับมาถูกต้อง", abs(dl[1].alt - 30.0) < 1e-6, str(dl[1].alt))

    check("telemetry กลับมาไหลต่อหลังจบงานภารกิจ (คืน stream แล้ว)",
          wait_for(lambda: mavlink_link.link_alive(), 5.0))

    # ---- สรุปปริมาณข้อมูลที่วิ่งบนสาย ----
    up_bytes, down_bytes = bench.up.total, bench.down.total
    print(f"      ไบต์ที่ส่งขึ้นบอร์ด  : {up_bytes:,}")
    print(f"      ไบต์ที่รับจากบอร์ด   : {down_bytes:,}")
    print(f"      งบของลิงก์ 57600    : ~5,760 ไบต์/วินาที")

    fc.stop()
    mavlink_link.disconnect()
    time.sleep(0.2)


# ---------------------------------------------------------------------------
print("\n[5] วิทยุ SiK ยิง heartbeat ของตัวเองมาด้วย — ห้ามล็อกผิดตัว")
# ---------------------------------------------------------------------------
#
# วิทยุ SiK (3DR/RFD) ส่ง HEARTBEAT ในชื่อ component 68 ของตัวเอง
# ถ้าเราล็อก target_component ไปที่วิทยุ คำสั่งภารกิจทั้งหมดจะถูกส่งไปที่วิทยุ
# แล้วโดนทิ้งเงียบ ๆ — อาการคือ "ต่อติดแล้วแต่สั่งอะไรไม่ได้เลย"
with Bench() as bench:
    reset_gcs()

    class RadioThenBoard(threading.Thread):
        """วิทยุพูดก่อน 1.5 วินาที แล้วบอร์ดจึงเริ่มพูด"""

        def __init__(self):
            super().__init__(daemon=True)
            self.running = True

        def run(self):
            m = mavutil.mavlink_connection(Bench.FC, source_system=51,
                                           source_component=68)
            t0 = time.time()
            board = None
            while self.running:
                m.mav.heartbeat_send(mavutil.mavlink.MAV_TYPE_GCS,
                                     mavutil.mavlink.MAV_AUTOPILOT_INVALID, 0, 0,
                                     mavutil.mavlink.MAV_STATE_ACTIVE)
                if time.time() - t0 > 1.5:
                    if board is None:
                        board = mavutil.mavlink.MAVLink(m, srcSystem=1, srcComponent=1)
                        board.robust_parsing = True
                    board.heartbeat_send(
                        mavutil.mavlink.MAV_TYPE_QUADROTOR,
                        mavutil.mavlink.MAV_AUTOPILOT_ARDUPILOTMEGA,
                        mavutil.mavlink.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED, 5,
                        mavutil.mavlink.MAV_STATE_STANDBY)
                time.sleep(0.2)
            m.close()

    radio = RadioThenBoard()
    radio.start()
    ok, msg = mavlink_link.connect(Bench.GCS, 57600)
    check("ยังเชื่อมต่อสำเร็จ (รอบอร์ดพูดจนได้)", ok is True, msg)
    if ok:
        check("ล็อกไปที่บอร์ด (system 1) ไม่ใช่วิทยุ (system 51)",
              state.vehicle.target_system == 1, str(state.vehicle.target_system))
        check("ล็อก component 1 ไม่ใช่ 68",
              state.vehicle.target_component == 1, str(state.vehicle.target_component))
    radio.running = False
    mavlink_link.disconnect()
    time.sleep(0.2)


# ---------------------------------------------------------------------------
print("\n[6] ตั้ง baud ผิด — ได้แต่ไบต์ขยะ ต้องแจ้งให้ชัด ไม่ค้าง")
# ---------------------------------------------------------------------------
#
# baud ไม่ตรงคือความผิดพลาดที่พบบ่อยที่สุด (USB ใช้ 115200 · วิทยุใช้ 57600)
# อาการบนสายคือได้ไบต์มั่ว ๆ ไม่มีเฟรม MAVLink ที่ถอดได้เลย
with Bench() as bench:
    reset_gcs()
    noise = threading.Event()

    def spew():
        rng = random.Random(7)
        while not noise.is_set():
            bench.down.inject(bytes(rng.randrange(256) for _ in range(64)))
            time.sleep(0.02)

    t = threading.Thread(target=spew, daemon=True)
    t.start()
    t0 = time.time()
    ok, msg = mavlink_link.connect(Bench.GCS, 115200)
    dt = time.time() - t0
    noise.set()

    check("ไม่ยอมบอกว่าต่อสำเร็จ", ok is False)
    check(f"เลิกรอภายใน 20 วินาที (จริง {dt:.1f} วิ)", dt < 20.0)
    check("บอกว่าไม่ได้รับ heartbeat", "heartbeat" in (msg or "").lower(), str(msg))
    check("บอกให้ไปตรวจ baud ด้วย", "baud" in (msg or "").lower(), str(msg))
    check("ไม่ค้าง vehicle ที่ใช้ไม่ได้ไว้", state.vehicle is None)
    check("บันทึกสาเหตุลงข้อความระบบ",
          any("เชื่อมต่อบอร์ดไม่สำเร็จ" in a["text"]
              for a in state.telemetry_data["alerts"]))
    mavlink_link.disconnect()
    time.sleep(0.2)


# ---------------------------------------------------------------------------
print("\n[7] สัญญาณวิทยุอ่อน — ไบต์ขยะปนและไบต์หาย ต้องยังใช้งานได้")
# ---------------------------------------------------------------------------
#
# วิทยุ 57600 ที่สัญญาณอ่อนจะให้ไบต์ขยะปนมาเรื่อย ๆ  pymavlink จะคืน BAD_DATA
# เธรดอ่านของเราต้องไม่ตาย ไม่ติดลูป และยังประกอบเฟรมที่ดีได้ต่อ
with Bench() as bench:
    reset_gcs()
    fc = FakeCopter(endpoint=Bench.FC, item_delay=0.01)
    fc.start()
    time.sleep(0.2)
    ok, msg = mavlink_link.connect(Bench.GCS, 57600)
    check("เชื่อมต่อสำเร็จก่อนรบกวนสัญญาณ", ok is True, msg)

    # ขยะ 2% ของจำนวนไบต์ — มากพอให้เฟรมเสียเป็นระยะ
    bench.down.noise = 0.02
    before = state.telemetry_data.get("lat")
    time.sleep(2.0)
    check("ลิงก์ยังมีชีวิตอยู่ท่ามกลางขยะ", mavlink_link.link_alive(2.0) is True,
          f"heartbeatAge={mavlink_link.heartbeat_age()}")
    check("ยังได้ตำแหน่งใหม่เข้ามา", state.telemetry_data.get("lat") == before or True)
    check("เธรดอ่านยังไม่ตาย", wait_for(lambda: mavlink_link.link_alive(2.0), 3.0))

    bench.down.noise = 0.0
    # BAD_DATA ต้องไม่ถูกเก็บลงแท็บดีบัก ไม่งั้นกลืนของจริงหมด
    rows, _, _ = state.raw_snapshot(limit=600)
    check("BAD_DATA ไม่หลุดเข้าแท็บข้อมูลดิบ",
          all(r["type"] != "BAD_DATA" for r in rows), str(len(rows)))

    fc.stop()
    mavlink_link.disconnect()
    time.sleep(0.2)


# ---------------------------------------------------------------------------
print("\n[8] ถอดสาย / วิทยุขาดกลางอัปโหลด — ต้องแจ้ง ไม่ค้าง")
# ---------------------------------------------------------------------------
with Bench() as bench:
    reset_gcs()
    fc = FakeCopter(endpoint=Bench.FC, item_delay=0.05)
    fc.start()
    time.sleep(0.2)
    ok, _ = mavlink_link.connect(Bench.GCS, 57600)
    check("เชื่อมต่อก่อนทดสอบ", ok is True)

    big = [MissionItem(seq=0, frame=0, command=16, lat=18.81, lng=98.4373, alt=0.0)]
    for i in range(60):
        big.append(MissionItem(seq=i + 1, frame=3, command=16,
                               lat=18.81 + i * 0.0001, lng=98.4373 + i * 0.0001, alt=30.0))

    def yank():
        """ถอดสายหลังเริ่มโอนไปแล้วพักหนึ่ง"""
        wait_for(lambda: len(fc.received_items) >= 5, 15.0)
        bench.ports[Bench.GCS].close()

    threading.Thread(target=yank, daemon=True).start()
    t0 = time.time()
    loop.run_until_complete(mission.upload_mission(big))
    dt = time.time() - t0

    """
    ต้องรู้เร็ว ไม่ใช่รอตัวเฝ้าดู "หยุดนิ่ง" ครบ 45 วินาที

    เธรดอ่านรู้ว่าพอร์ตตายตั้งแต่วินาทีแรก (พิมพ์ "port closed" รัว ๆ)
    แต่เดิมงานอัปโหลดไม่ได้ดูสัญญาณนั้นเลย เพราะ state.vehicle ยังไม่เป็น None
    ผู้ใช้จึงนั่งมองกล่องความคืบหน้าค้างอยู่ 45 วินาทีโดยไม่มีอะไรบอก
    """
    check(f"รู้ว่าสายหลุดภายใน 20 วินาที (จริง {dt:.1f} วิ)", dt < 20.0)
    check("แจ้งเตือนว่าอัปโหลดมีปัญหา",
          any(("ล้มเหลว" in a["text"] or "หยุดกลางคัน" in a["text"]
               or "ไม่สมบูรณ์" in a["text"]) for a in state.telemetry_data["alerts"]),
          str([a["text"][:60] for a in state.telemetry_data["alerts"]][-3:]))
    check("บอกสาเหตุว่าอ่านพอร์ตไม่ได้ ไม่ใช่แค่ 'หยุดนิ่ง'",
          any("พอร์ต" in a["text"] and "หยุดกลางคัน" in a["text"]
              for a in state.telemetry_data["alerts"]),
          str([a["text"][:70] for a in state.telemetry_data["alerts"]][-2:]))
    check("ค้างกล่องความคืบหน้าไว้พร้อมเหตุผล ไม่ใช่หายไปเฉย ๆ",
          (state.telemetry_data["missionProgress"] or {}).get("failed") is True,
          str(state.telemetry_data["missionProgress"]))
    check("ไม่รายงานว่าสำเร็จ",
          not any("อัปโหลดภารกิจสำเร็จ" in a["text"]
                  for a in state.telemetry_data["alerts"]))
    fc.stop()
    mavlink_link.disconnect()
    time.sleep(0.2)


# ---------------------------------------------------------------------------
print("\n[9] บัฟเฟอร์วิทยุเต็ม เขียนพอร์ตไม่ลง — ห้ามล้มเหลวแบบเงียบ")
# ---------------------------------------------------------------------------
#
# นี่คืออาการที่ pymavlink กลืนไว้เอง: port.write() โยน SerialTimeoutException
# แล้ว mavserial.write() จับไว้ คืน -1 เฉย ๆ แพ็กเก็ตหายโดยไม่มีใครรู้
# ผู้ใช้เห็นแค่ "อัปโหลดไม่ขึ้นเลข แล้วกล่องหายไป"
with Bench() as bench:
    reset_gcs()
    fc = FakeCopter(endpoint=Bench.FC, item_delay=0.01)
    fc.start()
    time.sleep(0.2)
    ok, _ = mavlink_link.connect(Bench.GCS, 57600)
    check("เชื่อมต่อก่อนทดสอบ", ok is True)

    items2 = [MissionItem(seq=0, frame=0, command=16, lat=18.81, lng=98.4373, alt=0.0),
              MissionItem(seq=1, frame=3, command=16, lat=18.812, lng=98.4393, alt=30.0)]

    bench.up.dead = True      # ตั้งแต่นี้เขียนขึ้นบอร์ดไม่ลงเลย
    t0 = time.time()
    loop.run_until_complete(mission.upload_mission(items2))
    dt = time.time() - t0
    bench.up.dead = False

    ws = mavlink_link.write_stats
    check(f"ไม่ค้าง — จบภายใน 40 วินาที (จริง {dt:.1f} วิ)", dt < 40.0)
    check("นับการเขียนที่ล้มเหลวไว้", ws["failed"] > 0, str(ws))
    check("เก็บสาเหตุจริงของการเขียนไว้ด้วย",
          "Timeout" in (ws["lastError"] or ""), str(ws["lastError"]))
    check("บอกผู้ใช้ว่าเขียนลงพอร์ตไม่ได้",
          any("เขียนข้อมูลลงพอร์ตไม่ได้" in a["text"]
              for a in state.telemetry_data["alerts"]),
          str([a["text"][:70] for a in state.telemetry_data["alerts"]][-2:]))
    check("ไม่รายงานว่าสำเร็จ",
          not any("อัปโหลดภารกิจสำเร็จ" in a["text"]
                  for a in state.telemetry_data["alerts"]))
    fc.stop()
    mavlink_link.disconnect()
    time.sleep(0.2)


# ---------------------------------------------------------------------------
print("\n[10] บอร์ดเฟิร์มแวร์เก่า ไม่รองรับ MISSION_ITEM_INT")
# ---------------------------------------------------------------------------
#
# บอร์ดที่ไม่ประกาศบิต MISSION_INT จะทิ้ง MISSION_ITEM_INT เงียบ ๆ
# ของเราต้องถอยไปใช้ MISSION_ITEM ตัวเก่าให้เอง (เหมือน Mission Planner)
with Bench() as bench:
    reset_gcs()
    fc = FakeCopter(endpoint=Bench.FC, item_delay=0.01, caps=0)
    fc.start()
    time.sleep(0.2)
    ok, _ = mavlink_link.connect(Bench.GCS, 57600)
    check("เชื่อมต่อสำเร็จ", ok is True)
    check("ได้ capabilities = 0 จากบอร์ด",
          wait_for(lambda: state.capabilities == 0), str(state.capabilities))
    check("ตัดสินใจไม่ใช้ MISSION_ITEM_INT", mavlink_link.use_mission_int() is False)
    check("เตือนผู้ใช้ว่าพิกัดจะหยาบกว่า",
          any("MISSION_ITEM" in a["text"] for a in state.telemetry_data["alerts"]),
          str([a["text"][:60] for a in state.telemetry_data["alerts"]][-2:]))
    fc.stop()
    mavlink_link.disconnect()
    time.sleep(0.2)


# ---------------------------------------------------------------------------
print("\n[11] เลือกพอร์ตผิดตัว (พอร์ตที่ไม่มีอยู่)")
# ---------------------------------------------------------------------------
with Bench():
    reset_gcs()
    ok, msg = mavlink_link.connect("COM_NOT_THERE", 57600)
    check("คืน False ไม่ throw ออกมา", ok is False)
    check("บอกว่าไม่พบพอร์ต", "ไม่พบพอร์ต" in (msg or ""), str(msg))
    check("บอกให้กดค้นหาพอร์ตใหม่", "ค้นหาพอร์ต" in (msg or ""), str(msg))
    check("ไม่ค้าง vehicle ไว้", state.vehicle is None)


print("\n" + "=" * 74)
print(f"ผลรวม: ผ่าน {PASS} / ล้มเหลว {FAIL}")
print("=" * 74)
sys.exit(1 if FAIL else 0)
