import { sql } from '@vercel/postgres';
import crypto from 'node:crypto';

async function ensureTable(){await sql`CREATE TABLE IF NOT EXISTS goonfx_deposits (id BIGSERIAL PRIMARY KEY, reference VARCHAR(32) UNIQUE NOT NULL, customer VARCHAR(80) NOT NULL, phone VARCHAR(20) NOT NULL, amount_kes INTEGER NOT NULL CHECK (amount_kes > 0), mpesa_code VARCHAR(24) UNIQUE NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'PENDING', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), reviewed_at TIMESTAMPTZ)`;}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 try{
  const {customer,phone,amount,transaction}=req.body||{};
  const name=String(customer||'').trim(), msisdn=String(phone||'').replace(/[\s-]/g,''), code=String(transaction||'').trim().toUpperCase(), value=Number(amount);
  if(name.length<2||name.length>80)return res.status(400).json({error:'Enter your GoonFx username or account ID.'});
  if(!/^(?:\+?254|0)7\d{8}$/.test(msisdn))return res.status(400).json({error:'Enter a valid Kenyan mobile number.'});
  if(!Number.isInteger(value)||value<10||value>500000)return res.status(400).json({error:'Deposit amount must be between KES 10 and KES 500,000.'});
  if(!/^[A-Z0-9]{8,20}$/.test(code))return res.status(400).json({error:'Enter the M-Pesa transaction code from your confirmation message.'});
  await ensureTable();
  const reference='GFX'+crypto.randomBytes(6).toString('hex').toUpperCase();
  const result=await sql`INSERT INTO goonfx_deposits (reference,customer,phone,amount_kes,mpesa_code) VALUES (${reference},${name},${msisdn},${value},${code}) RETURNING reference,status,created_at`;
  return res.status(201).json({ok:true,...result.rows[0]});
 }catch(e){if(e.code==='23505')return res.status(409).json({error:'That M-Pesa transaction code has already been submitted.'});console.error('Deposit submission error:',e);return res.status(503).json({error:'Deposit storage is not configured yet. Set the Vercel Postgres environment variables and try again.'});}
}