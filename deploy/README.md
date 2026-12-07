# Deploy Medi on an Oracle VM

The patient site uses `https://PUBLIC_IPV4` and the doctor and admin dashboard uses `https://PUBLIC_IPV4:8443`. Nginx serves both sites and forwards API and Socket.IO requests from both ports to Node on `127.0.0.1:4000`.

## Prepare the VM and release

- Use a Linux VM with Nginx, Node.js 24, npm, and Certbot 5.4 or newer. The systemd service needs `node` on the system PATH.
- Assign the VM a public IPv4 and allow inbound TCP ports `80`, `443`, and `8443` in both the Oracle network rules and the VM firewall. Keep the Node port `4000` private. [Oracle internet gateway and ingress rules](https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/managingIGs.htm)
- In Atlas, allow the VM's public IP and have a database user with read and write access. If you use a separate Atlas cluster for the demo, create demo consultation accounts there. [Atlas IP access list](https://www.mongodb.com/docs/atlas/security/add-ip-address-to-list/)

From PowerShell in the project root, install the two web apps' dependencies if needed, then build the release.

```powershell
npm --prefix frontend ci
npm --prefix dashboard ci
.\deploy\New-MediRelease.ps1
```

If PowerShell blocks the script, run it in a separate process with `powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\New-MediRelease.ps1`. Upload the resulting `deploy/medi-*.tar.gz` to the VM over SSH. The archive contains the built web apps and backend source. It excludes the local database credentials and Windows `node_modules`.

## Install the backend

Run the following on the VM. Replace the archive filename and the example IP with your actual values.

```bash
ARCHIVE="$HOME/medi-YYYYMMDD-HHMMSS.tar.gz"
PUBLIC_IPV4=203.0.113.10
RELEASE="/opt/medi/releases/$(basename "$ARCHIVE" .tar.gz)"

id -u medi >/dev/null 2>&1 || sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin medi
sudo install -d -m 0755 /opt/medi/releases
sudo install -d -o "$(id -un)" -g "$(id -gn)" -m 0755 "$RELEASE"
tar -xzf "$ARCHIVE" -C "$RELEASE"
npm --prefix "$RELEASE/backend" ci --omit=dev
sudo chown -R root:root "$RELEASE"
sudo ln -sfnT "$RELEASE" /opt/medi/current

sudo install -d -m 0700 /etc/medi
if ! sudo test -f /etc/medi/medi.env; then
  sudo install -m 0600 "$RELEASE/deploy/medi.env.example" /etc/medi/medi.env
fi
sudoedit /etc/medi/medi.env
```

Fill in `MONGO_URI`, set both web URLs to use your public IP, and set a fresh `JWT_SECRET_KEY` (for example, generate one with `openssl rand -hex 32`). Fill in the Cloudinary settings if you need the dashboard to upload doctor photos. Keep the environment file on the VM with root-only permissions.

```bash
sudo install -m 0644 "$RELEASE/deploy/medi.service" /etc/systemd/system/medi.service
sudo systemctl daemon-reload
sudo systemctl enable medi
sudo systemctl restart medi
sudo journalctl -u medi -n 25 --no-pager
```

Confirm the log shows both the server startup and **Connected to database!**. If you need fresh demo staff accounts, run the account setup script on the VM. Run it from an SSH terminal you control because it prints passwords.

```bash
sudo node --env-file=/etc/medi/medi.env /opt/medi/current/backend/scripts/createDemoAccounts.js
```

## Enable HTTPS

Install the HTTP configuration first so Let's Encrypt can reach the validation file. These commands use the standard Ubuntu Nginx paths.

```bash
sudo install -d -m 0755 /var/www/medi-acme /etc/nginx/snippets
sed "s/PUBLIC_IPV4/$PUBLIC_IPV4/g" "$RELEASE/deploy/nginx/medi-http.conf" +  | sudo tee /etc/nginx/conf.d/medi-http.conf >/dev/null
sudo nginx -t && sudo systemctl reload nginx

sudo certbot certonly --preferred-profile shortlived --webroot +  --webroot-path /var/www/medi-acme --ip-address "$PUBLIC_IPV4" +  --cert-name "$PUBLIC_IPV4" --deploy-hook 'systemctl reload nginx'
```

Once Certbot has issued the certificate, install the HTTPS configuration.

```bash
sudo install -m 0644 "$RELEASE/deploy/nginx/medi-app.conf" /etc/nginx/snippets/medi-app.conf
sed "s/PUBLIC_IPV4/$PUBLIC_IPV4/g" "$RELEASE/deploy/nginx/medi-https.conf" +  | sudo tee /etc/nginx/conf.d/medi-https.conf >/dev/null
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
```

Check that your Certbot installation schedules automatic renewals. IP certificates last about six days, and the deploy hook reloads Nginx when a certificate is renewed. [Let's Encrypt's IP certificate instructions](https://letsencrypt.org/2026/03/11/shorter-certs-certbot)

## Check the deployment

```bash
curl -fsS "https://$PUBLIC_IPV4/api/v1/user/doctors" >/dev/null
curl -fsS "https://$PUBLIC_IPV4:8443/" >/dev/null
curl -fsS "https://$PUBLIC_IPV4:8443/socket.io/?EIO=4&transport=polling"
```

The last request should return a Socket.IO handshake. On two devices, open the patient and doctor URLs, join the same appointment, and start each camera. Test on the same Wi-Fi first and then try one device on a hotspot. If the room and chat connect but WebRTC cannot send video on separate networks, configure a TURN relay and rebuild with the browser-safe ICE settings in `VITE_ICE_SERVERS`.
