import { sql } from '@vercel/postgres';
import crypto from 'node:crypto';
async function ensureTable(){await sql`CREATE TABLE IF NOT EXISTS goonfx_deposits (id BIGSERIAL PRIMARY KEY, reference VARCHAR(32) UNIQUE NOT NULL, customer VARCHAR(80) NOT NULL, phone VARCHAR(20) NOT NULL, amount_kes INTEGER NOT NULL CHECK (amount_kes > 0), mpesa_code VARCHAR(24) UNIQUE NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'PENDING', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), reviewed_at TIMESTAMPTZ)`;}
function authorised(req){const expected=process.env.GOONFX_DEPOSIT_ADMIN_KEY||'';const supplied=String(req.headers['x-admin-key']||'');if(!expected||!supplied)return false;const a=Buffer.from(expected),b=Buffer.from(supplied);return a.length===b.length&&crypto.timingSafeEqual(a,b);}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(!authorised(req))return res.status(401).json({error:'Administrator authentication failed.'});
 try{await ensureTable();
  if(req.method==='GET'){const result=await sql`SELECT reference,customer,phone,amount_kes,mpesa_code,status,created_at,reviewed_at FROM goonfx_deposits ORDER BY created_at DESC LIMIT 200`;return res.status(200).json({ok:true,deposits:result.rows});}
  if(req.method==='POST'){const {reference,decision}=req.body||{};if(!reference||!['APPROVED','REJECTED'].includes(decision))return res.status(400).json({error:'Provide a reference and APPROVED or REJECTED decision.'});const result=await sql`UPDATE goonfx_deposits SET status=${decision},reviewed_at=NOW() WHERE reference=${String(reference)} AND status='PENDING' RETURNING reference,status,amount_kes`;if(!result.rowCount)return res.status(404).json({error:'Pending deposit not found.'});return res.json({ok:true,deposit:result.rows[0],note:'Status updated only. No trading wallet has been credited.'});}
  return res.status(405).json({error:'Method not allowed'});
 }catch(e){console.error('Deposit admin error:',e);return res.status(503).json({error:'Deposit database is unavailable or not configured.'});}
}