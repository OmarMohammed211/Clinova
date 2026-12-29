# Local PostgreSQL with pgAdmin

Runs the safety API database and the clinical tables on a PostgreSQL server on this computer, without Supabase or Docker. It starts empty: nothing is copied from an existing Supabase project. **Synthetic data only.** Tested on PostgreSQL 18.6. See the [design](superpowers/specs/2026-12-29-local-postgresql-design.md) and the [decision](decisions/2026-12-29-local-postgresql.md).

Use the `postgres` login for the setup steps below and nothing else: it bypasses every access rule. Never put a password in a file, a SQL script or a chat.

## 1. Create the database

In pgAdmin, connect as `postgres`. Right-click **Databases** → **Create** → **Database**, and name it `clinova_dev`. Setup refuses any other name.

## 2. Run setup

1. Right-click `clinova_dev` → **Query Tool**.
2. Open `db/local/setup.sql` and run the whole file (F5), with nothing selected.

It either finishes completely or changes nothing. If you see an error, run `rollback;` before trying again.

Setup creates four roles that are visible across your whole server: `anon`, `authenticated`, `service_role` and `clinova_runtime`. If one already exists with unexpected rights, setup stops and names it.

## 3. Set the API password

Use a new password of 24 or more characters from a password manager. In PowerShell:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h 127.0.0.1 -U postgres -d clinova_dev -c "\password clinova_runtime"
```

It asks for the `postgres` password first, to connect, and then for the new password twice. Nothing appears as you type.

## 4. Add a person

In the Query Tool on `clinova_dev`, as `postgres`. Change `sara` in both places: lowercase letters, digits and underscores only. The role is `pharmacist` or `administrator`. If the login already exists from an earlier setup, leave out the `create role` line.

```sql
begin;
create role sara login in role authenticated;
with person as (
  insert into auth.users (login_name) values ('sara') returning id
)
insert into public.clinova_roles (user_id, role) select id, 'pharmacist' from person;
commit;
```

Set their password as in step 3, with their name instead of `clinova_runtime`.

They register their own connection in pgAdmin: host `127.0.0.1`, port `5432`, maintenance database `clinova_dev`, and their own username.

- A pharmacist can draft, read and approve clinical records. An administrator manages roles and reads the audit log. **An administrator can give themselves the pharmacist role and then approve**, so choose administrators carefully and review role changes in the audit log.
- Role rows show only IDs. To see names, run this as `postgres`: `select u.login_name, r.role from auth.users u join public.clinova_roles r on r.user_id = u.id;`
- New logins can also connect to your other databases if those still allow everyone to connect, which is PostgreSQL's default.

**To remove someone**, run `alter role sara nologin;` and close their open connections. Do not delete the login: a new one with the same name would inherit the old identity and its approvals.

## 5. Check the access rules

Open `db/local/verify.sql` in the Query Tool as `postgres` and run it. The **Messages** tab must show:

```text
PASS: Clinova access checks
```

Any `ERROR` means a check failed. Run `rollback;`, then fix what it names. The script undoes its own test data. Run it again whenever you add or remove a person. It compares every access rule with the ones setup recorded and names anything that changed.

## 6. Run the live database test

From the project folder in PowerShell. Enter the `clinova_runtime` password when asked.

```powershell
$env:CLINOVA_DB_HOST = '127.0.0.1'
$env:CLINOVA_DB_PORT = '5432'
$env:CLINOVA_DB_NAME = 'clinova_dev'
$env:CLINOVA_DB_USER = 'clinova_runtime'
$env:CLINOVA_DB_SSL_MODE = 'disable'
$password = Read-Host 'clinova_runtime password' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
try {
  $env:CLINOVA_DB_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  npm run test:postgres
} finally {
  Remove-Item Env:\CLINOVA_DB_PASSWORD -ErrorAction SilentlyContinue
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  $password.Dispose()
}
```

Expect `pass 1` and `fail 0`. `disable` turns off encryption, which the API accepts only for this computer.

## Optional: accept connections from this computer only

The installed server listens on all network interfaces. To limit it, run `alter system set listen_addresses = 'localhost';` as `postgres`, then restart the `postgresql-x64-18` Windows service. This affects every database on the server, so skip it if anything connects from another computer.

## Limits

- The API's readiness check needs PostgreSQL 17 or newer. It refuses to start if `clinova_runtime` has any extra table, column, sequence or object-creation right, including in `auth`. It does not check rights to run functions; `verify.sql` does.
- A pharmacist can approve their own draft, as in the original rules.
- `src/db/supabase.js` does not work with this database.
- Backups are your responsibility.

## Changing or undoing setup

`setup.sql` is generated. Edit `db/local/bootstrap.sql`, `db/local/baseline.sql` or the migrations, then run `node db/local/build.mjs`.

To undo it, delete the `clinova_dev` database in pgAdmin. That permanently deletes everything in it. The roles remain and are reused if you run setup again.
