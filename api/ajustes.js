import { neon } from '@neondatabase/serverless';
import { timingSafeEqual } from 'node:crypto';

function igual(a, b) {
  if (!a || !b) return false;
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

const DATA_RX = /^\d{4}-\d{2}-\d{2}$/;
const CHAPA_RX = /^\d{3,8}$/;

export async function handle(req, res, sql, env) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (!sql) return res.status(500).json({ erro: 'Banco de dados não configurado na Vercel (DATABASE_URL).' });
  if (!env.ACCESS_PASSWORD || !env.ADMIN_PASSWORD) return res.status(500).json({ erro: 'Senhas não configuradas na Vercel.' });

  const senha = req.headers['x-senha'];
  const admin = igual(senha, env.ADMIN_PASSWORD);
  const leitura = admin || igual(senha, env.ACCESS_PASSWORD);

  await sql`create table if not exists ajustes (
    id serial primary key,
    chapa text not null,
    data date not null,
    minutos integer not null,
    tipo text not null default 'extra',
    justificativa text not null,
    criado_em timestamptz not null default now(),
    excluido_em timestamptz
  )`;

  if (req.method === 'GET') {
    if (!leitura) return res.status(401).json({ erro: 'Senha incorreta.' });
    const r = await sql`select id, chapa, to_char(data, 'YYYY-MM-DD') as data, minutos, tipo, justificativa, criado_em
      from ajustes where excluido_em is null order by data, id`;
    return res.status(200).json({ ajustes: r });
  }

  if (req.method === 'POST') {
    if (!admin) return res.status(401).json({ erro: 'Senha de administrador incorreta.' });
    let b = req.body;
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
    if (!b) return res.status(400).json({ erro: 'Dados inválidos.' });
    const chapa = String(b.chapa || '');
    const data = String(b.data || '');
    const minutos = Number(b.minutos);
    const just = String(b.justificativa || '').trim();
    if (!CHAPA_RX.test(chapa)) return res.status(400).json({ erro: 'Colaborador inválido.' });
    if (!DATA_RX.test(data) || isNaN(Date.parse(data))) return res.status(400).json({ erro: 'Data inválida.' });
    if (!Number.isInteger(minutos) || minutos < 1 || minutos > 1440) return res.status(400).json({ erro: 'Informe as horas entre 0:01 e 24:00.' });
    if (just.length < 3) return res.status(400).json({ erro: 'Escreva a justificativa.' });
    if (just.length > 500) return res.status(400).json({ erro: 'A justificativa pode ter no máximo 500 caracteres.' });
    const r = await sql`insert into ajustes (chapa, data, minutos, tipo, justificativa)
      values (${chapa}, ${data}, ${minutos}, 'extra', ${just})
      returning id, chapa, to_char(data, 'YYYY-MM-DD') as data, minutos, tipo, justificativa, criado_em`;
    return res.status(201).json({ ajuste: r[0] });
  }

  if (req.method === 'DELETE') {
    if (!admin) return res.status(401).json({ erro: 'Senha de administrador incorreta.' });
    const id = Number((req.query && req.query.id) || new URL(req.url, 'http://x').searchParams.get('id'));
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'Lançamento inválido.' });
    const r = await sql`update ajustes set excluido_em = now() where id = ${id} and excluido_em is null returning id`;
    if (!r.length) return res.status(404).json({ erro: 'Lançamento não encontrado.' });
    return res.status(200).json({ excluido: id });
  }

  res.setHeader('Allow', 'GET, POST, DELETE');
  return res.status(405).json({ erro: 'Método não permitido.' });
}

export default async function handler(req, res) {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  try {
    return await handle(req, res, url ? neon(url) : null, process.env);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ erro: 'Erro no servidor ao acessar o banco de dados.' });
  }
}
