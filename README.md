# Loreto's Farm Tracker (PHP + MySQL)

Frontend: HTML, CSS, JavaScript. Backend: PHP 8 + MySQL (PDO). Built by JMBtech.

## Run it with XAMPP (Windows/Mac/Linux)

1. Start **Apache** and **MySQL** in XAMPP.
2. Copy the `farm-tracker` folder into `htdocs` (e.g. `C:\xampp\htdocs\farm-tracker`).
3. Open phpMyAdmin → **Import** → choose `database.sql` → Go. (Creates database `loreto_farm`.)
4. If your MySQL has a password, edit `api/config.php`.
5. Open `http://localhost/farm-tracker/` → **Open Farm Ledger**. The first visit asks you to **create the owner account**; after that, the sign-in screen is used and setup is locked.
6. More people: sign in, then sidebar → **+ Add staff login**.

On the farm network, other phones can open `http://<your-PC-IP>/farm-tracker/`. For the internet, host on any PHP/MySQL hosting and use **https**.

## Structure

- `index.html`, `style.css`, `script.js` — the app
- `api/auth.php` — login, logout, first-time setup, add staff (passwords hashed with `password_hash`)
- `api/data.php` — read all records; save/delete changes in one transaction (prepared statements, whitelisted tables/columns)
- `api/config.php` — database settings; `database.sql` — schema
- `sw.js`, `manifest.json`, `icon.svg` — installable app (needs http(s), not file://)

## Notes

- Other devices' changes appear within ~15 seconds. Editing needs a connection to the server (no offline queue).
- Backup: Reports → Backup (.json) / Export CSV / Restore backup. Also back up the MySQL database regularly (phpMyAdmin → Export).


## Financial tracking and breeding estimates

- Record each cash injection as a **Capital** transaction. Record purchases (feed, medicines, supplies, labor, equipment, etc.) as **Expense**, and sales/other farm earnings as **Sale**.
- Dashboard calculations: **Net profit = sales − expenses**; **Available cash = capital + sales − expenses**. Capital is not counted as income/profit.
- Health-record costs are included in expenses. Avoid recording the same medicine/vet bill again as a separate expense, or it will be counted twice.
- The breeding form estimates due dates from the selected dam species and breeding date. Pig gestation uses an approximate **114-day** estimate. Actual farrowing can vary; treat this as a reminder, not a guaranteed date.
- Currency display is Philippine pesos (PHP).
