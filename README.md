# HertsGas ERP — Phase 1 அமைப்பு வழிகாட்டி

Phase 1-இல் உள்ளவை: Customers, Products, Orders (phone/manual), WooCommerce order மற்றும் customer sync, புதிய website order வந்தவுடன் live alert (toast, ஒலி, bell badge, browser notification).

Stack: Next.js 16 · Supabase (Postgres, Auth, Realtime, RLS) · Vercel (London `lhr1`)

---

## 1. Supabase project

1. https://supabase.com இல் புதிய project உருவாக்கவும். **Region: London (eu-west-2)**.
2. **SQL Editor**-இல் கீழே உள்ள ஒன்பது files-ஐ இந்த வரிசையில் ஓட்டவும்:
   1. `supabase/migrations/20261205000001_init.sql`: tables, triggers, order எண்கள், alert trigger
   2. `supabase/migrations/20261205000002_rls.sql`: security (RLS) மற்றும் Realtime
   3. `supabase/migrations/20261205000003_product_images.sql`: product photos storage
   4. `supabase/migrations/20261205000004_invoice_payment_signature.sql`: payment method, delivery time, signature
   5. `supabase/migrations/20261205000005_reports_expenses.sql`: product cost price, expenses (Reports-க்கு)
   6. `supabase/migrations/20261206000006_stock.sql`: stock count, order-உடன் தானாக stock மாறுவது, low-stock alert
   7. `supabase/migrations/20261211000007_drivers_finance.sql`: drivers (order-க்கு driver), payments ledger, driver cash handover, driver-க்கு தன் jobs மட்டும் பார்க்கும் அனுமதி
   8. `supabase/migrations/20261219000008_driver_delivery.sql`: driver தானே Delivered/Failed பதிவு (காரணம், empties back), "paid" ஆக உருவாகும் order-க்கான payment fix, payments-ஐ delete செய்ய முடியாது
   9. `supabase/seed.sql`: HertsGas நிறுவனம், 21 products (இணையதள விலைகள்), website product IDs
   (அல்லது புதிய project-இல் `supabase/setup-all.sql` ஒன்றை மட்டும் ஓட்டினால் 001–008 + seed எல்லாம் ஒரே முறையில் நடக்கும்.)

3. **Authentication → Users → Add user**: office admin-இன் email மற்றும் password-ஐ client தானே உள்ளிட வேண்டும்.
4. அந்த user-ஐ owner ஆக்க SQL Editor-இல் ஓட்டவும் (email-ஐ மாற்றவும்):

   ```sql
   insert into public.memberships (user_id, org_id, role, full_name)
   select u.id, o.id, 'owner', 'Office admin'
   from auth.users u, public.organizations o
   where u.email = 'office@example.com' and o.slug = 'hertsgas';
   ```

   மற்ற staff-க்கும் இதையே செய்யவும். அவர்களுக்கு role `office` கொடுக்கவும். Drivers-க்கு Phase 2-இல் தனி app வரும்.
5. **Authentication → Sign In / Providers**: "Allow new users to sign up" என்பதை **OFF** செய்யவும். இது internal system.
6. Pro plan எடுத்தால் **PITR backups** on செய்யவும்.

## 2. Environment variables

`.env.example` கோப்பை `.env.local` ஆக copy செய்து மதிப்புகளை நிரப்பவும். Vercel-லும் அதே மதிப்புகள் தேவை.

| Variable | எங்கிருந்து |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | அதே இடம் (publishable key) |
| `SUPABASE_SECRET_KEY` | அதே இடம் (secret key). **Server-ல் மட்டும். வெளியே பகிர வேண்டாம்.** |
| `DEFAULT_ORG_SLUG` | `hertsgas` |
| `WOO_STORE_URL` | `https://hertsgas.co.uk` |
| `WOO_CONSUMER_KEY` / `WOO_CONSUMER_SECRET` | கீழே படி 3 |
| `WOO_WEBHOOK_SECRET` | நீண்ட random string: `openssl rand -hex 32` |
| `WOO_WRITE_BACK` | (விருப்பம்) `1` என்றால் app-இல் Delivered ஆன website order, website-இலும் Completed ஆகும். REST key-க்கு Read/Write permission வேண்டும். |
| `CRON_SECRET` | இன்னொரு random string: `openssl rand -hex 32` |

## 3. WooCommerce இணைப்பு (hertsgas.co.uk)

**REST API key (orders மற்றும் customers-ஐ படிக்க மட்டும்):**
WordPress admin → WooCommerce → Settings → Advanced → REST API → Add key. Permissions: **Read** மட்டும். கிடைக்கும் Consumer key மற்றும் secret-ஐ env-இல் சேர்க்கவும்.

**Webhooks (live alert-க்கு):**
WooCommerce → Settings → Advanced → Webhooks → Add webhook. கீழே உள்ள நான்கும் வேண்டும்:

- Order created
- Order updated
- Customer created
- Customer updated

எல்லாவற்றுக்கும் ஒரே அமைப்புகள்:

- Delivery URL: `https://<your-app>/api/webhooks/woocommerce?org=hertsgas`. App-இன் **Settings → Website sync** பக்கத்தில் சரியான URL காட்டப்படும்.
- Secret: `WOO_WEBHOOK_SECRET`
- API version: WP REST API Integration v3

**முதல் இணைப்புக்குப் பின்:** App → Settings → Website sync பக்கத்துக்குச் சென்று:

1. **Test connection** அழுத்தவும்.
2. **Import all customers** அழுத்தவும் (பழைய website customers வருவார்கள்).
3. **Sync orders now** அழுத்தவும் (கடந்த 2 நாள் orders வரும்).
4. **Products** பக்கத்தில் ஒவ்வொரு product-க்கும் WooCommerce product ID மற்றும் variation IDs சேர்க்கவும். அப்போதுதான் website orders சரியான product-உடன் இணையும். இணையாத orders "CHECK" எனக் குறிக்கப்படும்.

### Sync எப்படி வேலை செய்கிறது

- Website-இல் order வந்தவுடன் webhook (signature சரிபார்க்கப்படும்) வழியாக order உருவாகும். Customer தானாக email அல்லது phone மூலம் பொருத்தப்படுவார்; duplicate வராது. உடனே Realtime alert வரும்.
- Webhook தவறினால், cron (`vercel.json`) தினமும் காலை 6 மணிக்கு (UTC) மாற்றப்பட்ட orders-ஐ இழுக்கும். Pro plan எடுத்தால் schedule-ஐ `*/15 * * * *` ஆக மாற்றலாம். Settings → Website-இல் "Sync now" பட்டனும் உண்டு.
- `processing` / `on-hold` நிலையில் உள்ள orders மட்டும் import ஆகும். Website-இல் cancel அல்லது refund ஆனால் இங்கும் cancel ஆகும்.
- Exchange அல்லது new cylinder (+£50) விவரம் order meta-வில் இருந்து படிக்கப்படும். Delivery date: 2 PM cut-off விதி (UK நேரம், Mon–Fri).

### Live alert

Bell ஐகானைத் தொட்டு **"Turn on sound and pop-up alerts"** அழுத்தவும். இதை ஒவ்வொரு iPad அல்லது கணினியிலும் ஒருமுறை செய்ய வேண்டும்; browser-கள் ஒலிக்கு ஒரு தொடுதல் கேட்கும். அதன் பிறகு புதிய website order வரும்போது:

- toast காட்டப்படும்
- chime ஒலிக்கும்
- bell badge எண்ணிக்கை கூடும்
- tab பின்னணியில் இருந்தால் system notification வரும்

## 4. Local-ஆக ஓட்ட

```bash
npm install
```

```bash
npm run dev
```

http://localhost:3000 திறந்து login செய்யவும்.

### Demo mode test login (`DEMO_MODE=1`)

Dummy data மட்டும், Supabase தேவையில்லை. Login page-இல் "Test accounts" பொத்தானை அழுத்தினால் நேரடியாக உள்ளே செல்லும்.

| கணக்கு | Email | Password |
|---|---|---|
| Office (owner) | `demo@hertsgas.local` | `hertsgas-test` |
| Driver: Dan Driver | `dan@hertsgas.local` | `hertsgas-test` |
| Driver: Sam Patel | `sam@hertsgas.local` | `hertsgas-test` |

Password-ஐ மாற்ற `.env.local`-இல் `DEMO_PASSWORD=...` சேர்க்கவும். Drivers page-இல் புதிதாகச் சேர்க்கும் driver-க்கும் இதே password. Server restart செய்தால் data reset ஆகும், login-உம் மீண்டும் தேவை.

### Android phone-இல் சோதிக்க

Phone-உம் Mac-உம் ஒரே Wi-Fi-இல் இருக்க வேண்டும். Phone Chrome-இல் `http://<Mac IP>:3000` திறக்கவும் (Mac IP: `ipconfig getifaddr en0`).

⚠️ `http://IP` secure இல்லை, அதனால் **PWA install, offline (service worker) வேலை செய்யாது**. Install செய்த app-ஆக (PWA) சோதிக்க:

1. **USB (சிறந்தது):** Phone-இல் USB debugging on செய்து, Mac-இல் `adb reverse tcp:3000 tcp:3000` ஓட்டவும். பிறகு phone Chrome-இல் `http://localhost:3000` திறந்து ⋮ → *Add to Home screen / Install app*.
2. **USB இல்லாமல்:** Phone Chrome-இல் `chrome://flags/#unsafely-treat-insecure-origin-as-secure` → `http://<Mac IP>:3000` சேர்த்து Enable → Relaunch.
3. **Client சோதனைக்கு:** Vercel preview (HTTPS) link அனுப்புவது எளிது.

## 5. Vercel deploy

1. இந்த `app` folder-ஐ GitHub repo-வுக்கு push செய்து Vercel-இல் import செய்யவும்.
2. Environment variables (படி 2) அனைத்தையும் சேர்க்கவும்.
3. **Pro plan** பரிந்துரைக்கப்படுகிறது: 15 நிமிட cron-க்கும் வணிகப் பயன்பாட்டுக்கும் தேவை. Region `lhr1` (London) `vercel.json`-இல் ஏற்கனவே உள்ளது.
4. Deploy ஆன URL-ஐ WooCommerce webhooks-இல் போடவும்.

## பாதுகாப்பு

- ஒவ்வொரு table-இலும் RLS உள்ளது. ஒரு நிறுவனத்தின் staff அவர்களின் data-வை மட்டுமே பார்க்க முடியும் (SaaS-க்கு தயார்).
- Prices server-இல் மட்டுமே கணக்கிடப்படும்; browser அனுப்பும் விலையை நம்புவதில்லை.
- Webhook-இன் HMAC signature timing-safe முறையில் சரிபார்க்கப்படும். Cron Bearer secret மூலம் பாதுகாக்கப்படுகிறது.
- CSP, HSTS, frame-deny headers உள்ளன (`next.config.ts`).
- Products, Website sync பக்கங்களை owner மற்றும் admin மட்டுமே மாற்ற முடியும்.
