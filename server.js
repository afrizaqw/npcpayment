const express = require('express');
const fs = require('fs');
const QRCodeTerminal = require('qrcode-terminal');
const QRCodeLib = require('qrcode');
const { generateQRIS } = require('./lib');

const app = express();
const port = 3000;
const DB_FILE = './database.json';

app.use(express.static('public'));

// Fungsi Database
const getDB = () => JSON.parse(fs.readFileSync(DB_FILE));
const saveDB = (data) => fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));

// Inisialisasi Database jika belum ada
if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ transactions: [], users: {} }));
}

// ==========================================
// 1. SISTEM AUTH (Daftar & Login)
// ==========================================

app.get('/auth/signup', (req, res) => {
    const { user, pass } = req.query;
    if (!user || !pass) return res.json({ success: false, error: "Data tidak lengkap!" });

    const db = getDB();
    if (db.users[user]) {
        return res.json({ success: false, error: "Username sudah dipakai!" });
    }

    // Simpan data user (Password & Saldo awal 0)
    db.users[user] = {
        password: pass,
        balance: 0,
        created_at: new Date().toISOString()
    };
    
    saveDB(db);
    console.log(`[USER BARU] ${user} berhasil mendaftar.`);
    res.json({ success: true });
});

app.get('/auth/signin', (req, res) => {
    const { user, pass } = req.query;
    const db = getDB();

    if (db.users[user] && db.users[user].password === pass) {
        console.log(`[LOGIN] ${user} masuk ke sistem.`);
        res.json({ success: true });
    } else {
        res.json({ success: false, error: "Username atau Password salah!" });
    }
});

// ==========================================
// 2. SISTEM PEMBAYARAN
// ==========================================

app.get('/pay', async (req, res) => {
    const { user, amount } = req.query;
    if (!user || !amount) return res.status(400).json({ error: "Isi nama dan nominal!" });

    const kodeUnik = Math.floor(Math.random() * 900) + 100;
    const totalBayar = parseInt(amount) + kodeUnik;
    const qris = generateQRIS(totalBayar);
    const trxId = "TRX-" + Date.now();

    const now = new Date();
    const expiredAt = new Date(now.getTime() + 10 * 60000); // 10 Menit

    const db = getDB();
    db.transactions.push({
        id: trxId,
        user,
        nominal_asli: amount,
        total: totalBayar,
        status: "PENDING",
        created_at: now.toISOString(),
        expired_at: expiredAt.toISOString()
    });
    saveDB(db);

    console.log(`\n[TAGIHAN] ${user} -> Rp ${totalBayar}`);
    QRCodeTerminal.generate(qris, { small: true });

    try {
        const qrImageBase64 = await QRCodeLib.toDataURL(qris);
        res.json({
            trx_id: trxId,
            total: totalBayar,
            qr_image: qrImageBase64,
            expired_at: expiredAt.toISOString()
        });
    } catch (err) {
        res.status(500).send("Gagal bikin QR");
    }
});

app.get('/acc', (req, res) => {
    const { id } = req.query;
    const db = getDB();
    const idx = db.transactions.findIndex(t => t.id === id && t.status === "PENDING");

    if (idx === -1) return res.send("Transaksi Gak Ada!");

    const trx = db.transactions[idx];
    const fee = 500;
    const masukSaldo = parseInt(trx.nominal_asli) - fee;

    db.transactions[idx].status = "SUCCESS";
    
    // Update saldo di objek user yang baru
    if(db.users[trx.user]) {
        db.users[trx.user].balance += masukSaldo;
    } else {
        // Jika user belum ada di db.users (user lama), buatkan
        db.users[trx.user] = { balance: masukSaldo };
    }
    
    saveDB(db);
    res.send(`Sukses! Saldo ${trx.user} nambah Rp ${masukSaldo}.`);
});

// Cron Job Expired
setInterval(() => {
    const db = getDB();
    let updated = false;
    const now = new Date();
    db.transactions = db.transactions.map(trx => {
        if (trx.status === "PENDING" && new Date(trx.expired_at) < now) {
            trx.status = "EXPIRED";
            updated = true;
        }
        return trx;
    });
    if (updated) saveDB(db);
}, 60000);

app.listen(port, () => console.log(`Server lari di port ${port}`));
