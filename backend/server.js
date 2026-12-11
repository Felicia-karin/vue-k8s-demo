const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const { createClient } = require('redis');

const app = express();
const PORT = process.env.PORT || 3000;

// PostgreSQL Connection
const pool = new Pool({
  host: process.env.DB_HOST || 'postgres-service',
  user: process.env.DB_USER || 'admin',
  password: process.env.DB_PASSWORD || 'secretpassword',
  database: process.env.DB_NAME || 'mydb',
  port: 5432,
});

// Redis Connection
const redisClient = createClient({
  url: `redis://${process.env.REDIS_HOST || 'redis-service'}:6379`
});

redisClient.on('error', (err) => console.log('Redis Client Error', err));

(async () => {
  await redisClient.connect();
  console.log('✅ Connected to Redis');
})();

app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

app.get('/api/welcome', (req, res) => {
  res.json({
    message: 'Welcome from Node.js Backend! 🚀',
    timestamp: new Date().toISOString(),
    pod: process.env.HOSTNAME || 'local',
  });
});

// GET: Read all users
app.get('/api/users', async (req, res) => {
  try {
    const cachedUsers = await redisClient.get('users_list');
    
    if (cachedUsers) {
      console.log('⚡ Serving from Redis Cache');
      return res.json(JSON.parse(cachedUsers));
    }

    console.log('🐘 Querying PostgreSQL...');
    const result = await pool.query('SELECT name, email, username, is_active FROM users');
    const users = result.rows.map(row => ({
      name: row.name,
      email: row.email,
      username: row.username,
      isActive: row.is_active
    }));

    await redisClient.setEx('users_list', 60, JSON.stringify(users));
    res.json(users);
  } catch (err) {
    console.error('Database error:', err);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// 🆕 POST: Create a new user
app.post('/api/users', async (req, res) => {
  const { name, email, username } = req.body;

  if (!name || !email || !username) {
    return res.status(400).json({ error: 'Name, email, and username are required' });
  }

  try {
    console.log(`✍️ Inserting new user: ${name}`);
    const result = await pool.query(
      'INSERT INTO users (name, email, username, is_active) VALUES ($1, $2, $3, true) RETURNING *',
      [name, email, username]
    );

    // 🧹 Clear the Redis cache so the frontend gets the fresh list!
    await redisClient.del('users_list');
    console.log('🧹 Cache cleared');

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Insert error:', err);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

app.listen(PORT, () => {
  console.log(`✅ Backend running on port ${PORT}`);
});