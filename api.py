import os
from contextlib import asynccontextmanager

import asyncpg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from openai import AsyncOpenAI, OpenAIError
from pydantic import BaseModel, Field

from order import place_order

load_dotenv()

ORDERS_PER_DAY = 50
RAIN_COOLDOWN_SECONDS = 20

ai = AsyncOpenAI(timeout=10, max_retries=1)


@asynccontextmanager
async def lifespan(app):
    app.state.pool = await asyncpg.create_pool(
        os.environ["DATABASE_URL"], ssl="require", min_size=1, max_size=3
    )
    yield
    await app.state.pool.close()


app = FastAPI(title="Dabbawala AI", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        os.getenv("FRONTEND_URL", "http://localhost:5173"),
    ],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class NewOrder(BaseModel):
    message: str = Field(min_length=1, max_length=200)


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/orders", status_code=201)
async def create_order(order: NewOrder):
    message = order.message.strip()
    if not message:
        raise HTTPException(422, "Please write a message.")

    # Messages appear on a public page, so check them first (this check is free)
    try:
        check = await ai.moderations.create(
            model="omni-moderation-latest", input=message
        )
    except OpenAIError:
        raise HTTPException(503, "Can't take orders right now. Please try again.")
    if check.results[0].flagged:
        raise HTTPException(400, "Please try a friendlier message.")

    async with app.state.pool.acquire() as conn:
        async with conn.transaction():
            # One order at a time, so nobody can slip past the daily limit
            await conn.execute("select pg_advisory_xact_lock(1)")
            today = await conn.fetchval(
                "select count(*) from orders "
                "where created_at > now() - interval '1 day'"
            )
            if today >= ORDERS_PER_DAY:
                raise HTTPException(429, "The kitchen is full today. Come back tomorrow!")
            order_id = await place_order(conn, message)

    return {"order_id": str(order_id)}


@app.post("/rain", status_code=201)
async def make_it_rain():
    async with app.state.pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("select pg_advisory_xact_lock(2)")
            just_rained = await conn.fetchval(
                "select exists (select 1 from rain_events "
                "where created_at > now() - make_interval(secs => $1))",
                RAIN_COOLDOWN_SECONDS,
            )
            if just_rained:
                raise HTTPException(429, "It just rained. Give them a moment!")
            await conn.execute("insert into rain_events default values")

    return {"status": "raining"}