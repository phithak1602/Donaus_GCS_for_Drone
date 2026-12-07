#!/usr/bin/env bash
# =============================================================================
#  ติดตั้ง WiFi Manager สำหรับชุดควบคุมโดรน บน Raspberry Pi
#
#  สิ่งที่สคริปต์นี้ทำ
#    1. ตั้งชื่อเครื่องเป็น pi-drone  -> เข้าเว็บผ่าน http://pi-drone.local:8001
#    2. ติดตั้ง avahi-daemon (mDNS) ให้ชื่อ .local ใช้งานได้
#    3. สร้างโปรไฟล์ฮอตสปอต Drone_Setup ใน NetworkManager
#    4. ตั้ง captive portal ให้มือถือเด้งหน้าตั้งค่าเองเมื่อต่อฮอตสปอต
#    5. ติดตั้ง systemd service (drone-gcs) ให้ backend เริ่มเองตอนเปิดเครื่อง
#
#  วิธีใช้
#    sudo bash backend/setup/install_wifi_manager.sh --hotspot-password "รหัสใหม่"
#    sudo bash backend/setup/install_wifi_manager.sh     # ไม่ใส่ = สุ่มรหัสให้แล้วพิมพ์ออกจอ
#
#  รหัสฮอตสปอตกับพอร์ตถูกเก็บที่ /etc/drone-gcs.env (อ่านได้เฉพาะ root)
#
#  ต้องใช้กับ Raspberry Pi OS Bookworm ขึ้นไป (ใช้ NetworkManager เป็นค่าเริ่มต้น)
# =============================================================================
set -euo pipefail

HOSTNAME_NEW="pi-drone"
HOTSPOT_SSID="Drone_Setup"
HOTSPOT_PASSWORD=""   # ไม่มีค่าตายตัว — ไม่ใส่ --hotspot-password จะสุ่มให้แต่ละเครื่อง
APP_PORT="8001"   # ต้องตรงกับ SERVER_PORT ใน backend/app/config.py
CAPTIVE_PORTAL="yes"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --hostname)          HOSTNAME_NEW="$2"; shift 2 ;;
    --hotspot-ssid)      HOTSPOT_SSID="$2"; shift 2 ;;
    --hotspot-password)  HOTSPOT_PASSWORD="$2"; shift 2 ;;
    --port)              APP_PORT="$2"; shift 2 ;;
    --no-captive-portal) CAPTIVE_PORTAL="no"; shift ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) echo "ไม่รู้จักตัวเลือก: $1"; exit 1 ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "กรุณารันด้วย sudo"; exit 1
fi

if ! command -v nmcli >/dev/null 2>&1; then
  echo "ไม่พบ nmcli — เครื่องนี้ไม่ได้ใช้ NetworkManager"
  echo "Raspberry Pi OS Bookworm ขึ้นไปจะมีมาให้ หรือติดตั้งด้วย: apt install network-manager"
  exit 1
fi

HOTSPOT_PASSWORD_GENERATED="no"
if [[ -z "$HOTSPOT_PASSWORD" ]]; then
  # ตัดตัวที่อ่านสับสนง่ายออก (0/O, 1/l/I) เพราะต้องพิมพ์ตามบนมือถือ
  HOTSPOT_PASSWORD="$(LC_ALL=C tr -dc 'abcdefghijkmnpqrstuvwxyz23456789' </dev/urandom | head -c 12 || true)"
  HOTSPOT_PASSWORD_GENERATED="yes"
fi

if [[ ${#HOTSPOT_PASSWORD} -lt 8 ]]; then
  echo "รหัสผ่านฮอตสปอตต้องยาวอย่างน้อย 8 ตัวอักษร (ข้อกำหนดของ WPA2)"; exit 1
fi

BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT_DIR="$(dirname "$BACKEND_DIR")"
RUN_USER="${SUDO_USER:-pi}"

echo "==============================================================="
echo " ติดตั้ง WiFi Manager"
echo "   ชื่อเครื่อง   : $HOSTNAME_NEW  (http://$HOSTNAME_NEW.local:$APP_PORT)"
echo "   ฮอตสปอต      : $HOTSPOT_SSID"
echo "   โฟลเดอร์     : $PROJECT_DIR"
echo "   รันในนามผู้ใช้: $RUN_USER"
echo "==============================================================="

# --- 1. ชื่อเครื่อง --------------------------------------------------------
echo "[1/5] ตั้งชื่อเครื่องเป็น $HOSTNAME_NEW"
CURRENT_HOST="$(hostname)"
if [[ "$CURRENT_HOST" != "$HOSTNAME_NEW" ]]; then
  hostnamectl set-hostname "$HOSTNAME_NEW"
  # /etc/hosts ต้องมีชื่อใหม่ ไม่งั้นคำสั่ง sudo จะช้าเพราะ resolve ชื่อตัวเองไม่ได้
  if grep -qE "^127\.0\.1\.1" /etc/hosts; then
    sed -i "s/^127\.0\.1\.1.*/127.0.1.1\t$HOSTNAME_NEW/" /etc/hosts
  else
    echo -e "127.0.1.1\t$HOSTNAME_NEW" >> /etc/hosts
  fi
  echo "      เปลี่ยนจาก $CURRENT_HOST -> $HOSTNAME_NEW"
else
  echo "      ชื่อถูกต้องอยู่แล้ว"
fi

# --- 2. mDNS (.local) ------------------------------------------------------
echo "[2/5] ติดตั้ง/เปิด avahi-daemon สำหรับชื่อ .local"
if ! dpkg -s avahi-daemon >/dev/null 2>&1; then
  apt-get update -qq
  apt-get install -y avahi-daemon
fi
systemctl enable --now avahi-daemon
echo "      เรียบร้อย — จะเข้าถึงได้ที่ http://$HOSTNAME_NEW.local:$APP_PORT"

# --- 3. โปรไฟล์ฮอตสปอต ----------------------------------------------------
echo "[3/5] สร้างโปรไฟล์ฮอตสปอต $HOTSPOT_SSID"
WIFI_IFACE="$(nmcli -t -f DEVICE,TYPE device status | awk -F: '$2=="wifi"{print $1; exit}')"
if [[ -z "$WIFI_IFACE" ]]; then
  echo "      ไม่พบการ์ด WiFi"; exit 1
fi
echo "      ใช้การ์ด: $WIFI_IFACE"

nmcli connection delete "$HOTSPOT_SSID" >/dev/null 2>&1 || true
nmcli connection add type wifi ifname "$WIFI_IFACE" con-name "$HOTSPOT_SSID" \
      autoconnect no ssid "$HOTSPOT_SSID" >/dev/null

# autoconnect no = ไม่ให้ NetworkManager เปิดฮอตสปอตเองตอนบูต
# ปล่อยให้ watchdog ในตัวโปรแกรมเป็นคนตัดสินใจ จะได้ไม่แย่งกับเครือข่ายปกติ
nmcli connection modify "$HOTSPOT_SSID" \
      802-11-wireless.mode ap \
      802-11-wireless.band bg \
      ipv4.method shared \
      wifi-sec.key-mgmt wpa-psk \
      wifi-sec.psk "$HOTSPOT_PASSWORD" >/dev/null
echo "      เรียบร้อย"

# --- 4. Captive portal -----------------------------------------------------
if [[ "$CAPTIVE_PORTAL" == "yes" ]]; then
  echo "[4/5] ตั้ง captive portal"
  mkdir -p /etc/NetworkManager/dnsmasq-shared.d
  # ตอนอยู่โหมดฮอตสปอตไม่มีอินเทอร์เน็ตอยู่แล้ว จึงชี้ทุกโดเมนมาที่ชุดควบคุม
  # เพื่อให้มือถือเด้งหน้าตั้งค่าขึ้นมาเอง
  cat > /etc/NetworkManager/dnsmasq-shared.d/drone-captive.conf <<EOF
# ชี้ทุกโดเมนมาที่ชุดควบคุม ใช้เฉพาะตอนเป็นฮอตสปอต (ipv4.method shared)
address=/#/10.42.0.1
EOF

  # ส่งต่อพอร์ต 80 -> พอร์ตของแอป จะได้ไม่ต้องพิมพ์ :8001
  if command -v iptables >/dev/null 2>&1; then
    cat > /etc/systemd/system/drone-captive-redirect.service <<EOF
[Unit]
Description=Drone GCS captive portal port redirect (80 -> $APP_PORT)
After=NetworkManager.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/sbin/iptables -t nat -A PREROUTING -i $WIFI_IFACE -p tcp --dport 80 -j REDIRECT --to-port $APP_PORT
ExecStop=/sbin/iptables -t nat -D PREROUTING -i $WIFI_IFACE -p tcp --dport 80 -j REDIRECT --to-port $APP_PORT

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable --now drone-captive-redirect.service >/dev/null 2>&1 || true
    echo "      เรียบร้อย (พอร์ต 80 -> $APP_PORT)"
  else
    echo "      ข้ามการส่งต่อพอร์ต (ไม่มี iptables)"
  fi
else
  echo "[4/5] ข้าม captive portal ตามที่สั่ง"
fi

# --- 5. systemd service ----------------------------------------------------
echo "[5/5] ติดตั้ง service ให้เริ่มเองตอนเปิดเครื่อง"

# ลบ unit ชื่อเดิมสมัยเป็นระบบรถก่อน
#
# ถ้าไม่ลบ เครื่องที่เคยติดตั้งรุ่นเก่าไว้จะมี service สองตัวแย่งพอร์ตเดียวกัน
# ตัวเก่าชนะเพราะเริ่มก่อน แล้วโค้ดใหม่จะไม่ทำงานเลยโดยไม่มีอะไรฟ้อง
for _old in rover-gcs.service rover-captive-redirect.service; do
  if systemctl list-unit-files "$_old" >/dev/null 2>&1      && systemctl cat "$_old" >/dev/null 2>&1; then
    echo "      พบ service ชื่อเดิม $_old — ปิดและลบทิ้ง"
    systemctl disable --now "$_old" >/dev/null 2>&1 || true
    rm -f "/etc/systemd/system/$_old"
  fi
done
rm -f /etc/NetworkManager/dnsmasq-shared.d/rover-captive.conf
systemctl daemon-reload
# ใช้ Python ใน backend/.venv ถ้ามี (ตามขั้นตอนใน README)
# Bookworm ห้าม pip install ลง Python ของระบบ (PEP 668) ถ้าชี้ไปที่ python3 ของระบบ
# service จะล้มทันทีเพราะหา fastapi/pymavlink ไม่เจอ
if [[ -x "$BACKEND_DIR/.venv/bin/python" ]]; then
  PYTHON_BIN="$BACKEND_DIR/.venv/bin/python"
else
  PYTHON_BIN="$(command -v python3)"
  if ! "$PYTHON_BIN" -c "import fastapi, uvicorn, pymavlink, serial" >/dev/null 2>&1; then
    echo "      คำเตือน: ไม่พบ $BACKEND_DIR/.venv และ python3 ของระบบไม่มีแพ็กเกจที่ต้องใช้"
    echo "      สร้าง venv ก่อน:  cd $BACKEND_DIR && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt"
    echo "      แล้วรันสคริปต์นี้ซ้ำ"
  fi
fi
echo "      ใช้ Python: $PYTHON_BIN"

# ค่าเฉพาะเครื่อง (รวมรหัสฮอตสปอต) แยกไว้ในไฟล์ที่อ่านได้เฉพาะ root
# ไม่ใส่ลงไฟล์ service ตรง ๆ เพราะ /etc/systemd/system อ่านได้ทุกคนในเครื่อง
ENV_FILE=/etc/drone-gcs.env
install -m 600 -o root -g root /dev/null "$ENV_FILE"
# systemd อ่านค่าในเครื่องหมายคำพูดได้ — escape \ กับ " ไว้เผื่อรหัสมีอักขระพิเศษ/ช่องว่าง
_pw_escaped="$(printf '%s' "$HOTSPOT_PASSWORD" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')"
cat > "$ENV_FILE" <<EOF
GCS_PORT=$APP_PORT
GCS_HOTSPOT_PASSWORD="$_pw_escaped"
PYTHONUNBUFFERED=1
EOF
echo "      เก็บค่าตั้งไว้ที่ $ENV_FILE (อ่านได้เฉพาะ root)"

cat > /etc/systemd/system/drone-gcs.service <<EOF
[Unit]
Description=Drone GCS backend (WiFi Manager + MAVLink)
After=NetworkManager.service
Wants=NetworkManager.service

[Service]
Type=simple
User=root
WorkingDirectory=$BACKEND_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$PYTHON_BIN main.py
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable drone-gcs.service
echo "      เรียบร้อย"

# --- ตรวจว่าผู้ใช้ธรรมดาสั่ง NetworkManager ได้ไหม -------------------------
if ! id -nG "$RUN_USER" 2>/dev/null | grep -qw netdev; then
  usermod -aG netdev "$RUN_USER" 2>/dev/null || true
  echo ""
  echo "หมายเหตุ: เพิ่มผู้ใช้ $RUN_USER เข้ากลุ่ม netdev แล้ว"
  echo "          (service รันด้วย root อยู่แล้วจึงสั่ง NetworkManager ได้)"
fi

cat <<EOF

===============================================================
 ติดตั้งเสร็จเรียบร้อย
===============================================================

เริ่มใช้งาน
    sudo systemctl start drone-gcs
    sudo systemctl status drone-gcs
    journalctl -u drone-gcs -f          # ดู log สด

การเข้าถึงหน้าเว็บ
    ตอนต่อ WiFi ปกติ : http://$HOSTNAME_NEW.local:$APP_PORT
    ตอนเป็นฮอตสปอต   : ต่อ WiFi "$HOTSPOT_SSID" (รหัส $HOTSPOT_PASSWORD)
$( [[ "$HOTSPOT_PASSWORD_GENERATED" == "yes" ]] && echo "                        ^ รหัสนี้สุ่มขึ้นใหม่ — จดไว้ (ดูอีกครั้งได้ด้วย sudo cat $ENV_FILE)" )
                        แล้วเปิด http://$HOSTNAME_NEW.local:$APP_PORT
                        หรือ http://10.42.0.1:$APP_PORT
                        (มือถือส่วนใหญ่จะเด้งหน้าตั้งค่าขึ้นมาเอง)

การทำงานอัตโนมัติ
    เมื่อชุดควบคุมหาเครือข่ายไม่เจอเกิน 30 วินาที จะเปิดฮอตสปอตให้เอง
    เมื่อตั้งค่า WiFi ใหม่แล้วต่อไม่สำเร็จ จะกลับมาเปิดฮอตสปอตคืนอัตโนมัติ

ทดสอบทันที
    sudo nmcli connection up $HOTSPOT_SSID     # เปิดฮอตสปอตเอง
    sudo nmcli connection down $HOTSPOT_SSID   # ปิด

EOF
