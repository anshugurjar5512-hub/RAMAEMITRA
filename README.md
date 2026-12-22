# Rama Emitra Service — Self-Service Print System

Customer counter par **QR scan** karke phone se file bhejta hai, live bill dekhta hai aur token leta hai.
Dukaan ke computer par **Owner Dashboard** me order queue me aa jata hai — wahi se print nikalo, daybook hisaab dekho.

Rate pehle se lage hain: B/W ₹10/page, Colour ₹20/page, Photo ₹50 ki 8, Passport A4 sheet ₹100, ID card ₹100, Resume ₹50.
Rate kabhi bhi Dashboard → Settings se badal sakte ho.

---

## Render par Free me Host Karna (Step by Step)

1. Is folder ka code **GitHub** par ek nayi repository me daalo (github.com par free account banta hai).
2. **render.com** par free account banao (GitHub se login kar sakte ho).
3. Render dashboard me **New + → Web Service** dabao, apni GitHub repository chuno.
4. Ye setting rakho:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
5. **Environment Variables** me ye daalo (neeche samjhaya hai):
   - `OWNER_PASSWORD` = apna mazboot password (ye dashboard ka password hai)
   - `UPI_ID` = tumhari UPI ID (jaise `ramaemitra@okhdfcbank`)
   - `PUBLIC_URL` = deploy ke baad mila link (jaise `https://rama-emitra-print.onrender.com`) — pehli baar khaali chhod sakte ho, link milne ke baad daal kar dobara deploy kar dena, taaki QR poster me sahi link aaye.
6. **Create Web Service** dabao. 2–3 minute me tumhara link taiyaar ho jayega.
7. Link kholo — customer wala page dikhega. Dashboard ke liye link ke aage `/owner` lagao
   (jaise `https://rama-emitra-print.onrender.com/owner`) aur apne password se login karo.
8. Dashboard → **Counter QR** tab → **Poster Print Karein** → poster print karke counter par lagao. Bas, system chalu!

> ⚠️ **Password zaroor badalna:** Agar `OWNER_PASSWORD` nahi daala to default password `rama123` chalega,
> jo sabko pata chal sakta hai. Hosting par apna password daalna mat bhoolna.

## Apne Computer par Test Karna

```
npm install
npm start
```
Phir browser me `http://localhost:3000` (customer) aur `http://localhost:3000/owner` (dashboard, password `rama123`).

## Environment Variables

| Naam | Kaam | Default |
|---|---|---|
| `PORT` | Server port (Render khud deta hai) | `3000` |
| `OWNER_PASSWORD` | Dashboard login password | `rama123` ⚠️ badlein |
| `UPI_ID` | Customer ko dikhne wali UPI ID | `yourshop@upi` |
| `PUBLIC_URL` | QR poster ke liye site ka poora link | request se apne aap |
| `DATA_DIR` | Data (order/settings/file) kaha save ho | `./data` |

## Kaise Kaam Karta Hai

- **Customer page (`/`):** Document print (B/W–Colour, page, copy), Photo sheet (₹50 ki 8),
  Passport photo A4 sheet, ID front-back ek page par, Resume form. Live bill, naam/mobile (optional),
  payment Cash (counter) ya UPI. Order par token milta hai, jaise **RE-P101**.
- **Password wala PDF** (e-Aadhaar aadi): customer password bharta hai, dashboard me dikhta hai.
  **Print Ho Gaya** dabate hi file aur password dono delete ho jate hain.
- **Owner dashboard (`/owner`):** Print queue (Approve & Print se file khulti hai, Ctrl+P se print),
  Print Ho Gaya / Cancel, Payment Mil Gaya, Daybook (aaj ke order, cash/UPI hisaab, CSV download),
  Counter QR poster, Settings (dukaan naam, UPI ID, rate).

## Sachi Baatein (Limits)

- **Auto-print abhi nahi hai:** Order aane par dashboard me dikhega, print tumhe **Approve & Print**
  dabakar nikaalna hoga. Printer par apne aap print aane ke liye dukaan ke computer par ek chhota
  agent lagana hoga — ye agla step hai.
- **UPI payment manual hai:** Customer tumhari UPI ID par payment karega, tum counter par confirm
  karke dashboard me **Payment Mil Gaya** dabao. Payment apne aap check nahi hota.
- **Free hosting ki disk asthaayi (ephemeral) hai:** Render free tier par server restart/redeploy
  hone par `data/` folder ke order, settings aur upload ki gayi file **mit sakti hain**.
  Roz ka hisaab Daybook se CSV download karke rakh lena. Hamesha ke liye data chahiye to
  paid disk ya alag database/storage jodna hoga.
- **Free tier so jata hai:** Kuch der koi na aaye to Render free service sleep ho jati hai,
  pehla customer aane par khulne me 30–60 second lag sakte hain. Dukaan khulte hi dashboard
  ek baar khol lena, service jaag jayegi.
- Ek order me zyada se zyada **10 file**, har file **20 MB** tak. Sirf PDF aur photo (JPG/PNG/WebP).

## Suraksha

- Dashboard aur saari owner API password se band hain; customer order list nahi dekh sakta.
- Upload file ke naam random bante hain, folder listing band hai.
- Print/cancel ke baad customer ki file aur PDF password delete ho jata hai.
