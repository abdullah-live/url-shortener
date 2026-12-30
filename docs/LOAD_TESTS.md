# Load test report

**Question:** can the system redirect 1,200 people per second, with 95% of the answers within 50 ms?

**Answer: no, not on this laptop.** Only 1 of 5 runs with a filled cache met this target. **700 per second
works well:** for 10 minutes, 95% of the answers came within 5 ms, and no click was lost.

## Test setup

Measured on 29 December 2026. The load generator, the app and the databases all ran on **one laptop**, so they
compete for the same 4 cores.

| Part           | Used in the tests                                       |
| -------------- | ------------------------------------------------------- |
| Processor      | Intel Core i5-8350U, 4 cores, 8 threads                 |
| Memory         | 16 GB, and Docker may use 8 GB of it                    |
| System         | Windows 11 Pro, with Ubuntu 24.04 in WSL 2              |
| Docker         | Docker Engine 29.10.2 and Compose 5.8.1, inside WSL     |
| App            | 2 API processes and 1 worker, Node.js 24.24.0           |
| Web server     | Caddy 2.11.9                                            |
| Databases      | PostgreSQL 18.7 and Redis 8.12.2, one of each           |
| Load generator | [k6](https://k6.io) 2.4.0                               |
| Data           | 5 million links: 1,018 MB of data and 484 MB of indexes |

The versions were read from the Docker images of the tests and from the laptop on the same day.

**How each test was run**

- k6 starts a fixed number of requests per second and does not follow the redirects. "Not sent" means that
  it was still waiting for old answers and could not start a request in time.
- A few links get most of the clicks (Zipf distribution).
- All requests come from one address, so the rate limits were set much higher. They are still counted.
- The tests ran one after another. Each one starts with a warm-up that is not counted:

| Test              | Before the measurement                                 | During the measurement                                    |
| ----------------- | ------------------------------------------------------ | --------------------------------------------------------- |
| Filled cache      | Redis is emptied, then 20 s of requests fill the cache | 1 or 10 minutes at a fixed rate                           |
| No cache          | 10 s of requests, with the cache switched off          | 1 minute at a fixed rate                                  |
| Empty cache       | 10 s of requests, then Redis is emptied                | 1 minute at a fixed rate                                  |
| A part fails      | The same as for the filled cache                       | 40 or 60 s, and the part is stopped halfway               |
| Finding the limit | 20 s of requests                                       | Steps of 1 minute, each with 400 more requests per second |

- A second copy of the app was running without visitors. It used about 5% of one core.

## Speed

| Test                                                  | Runs | Median       | 95% within     | 99% within     | Not sent   | Database reads  |
| ----------------------------------------------------- | ---- | ------------ | -------------- | -------------- | ---------- | --------------- |
| 700 per second, 1 min                                 | 3    | 2.4 - 2.7 ms | 5 - 8 ms       | 8 - 58 ms      | 0          | 322 - 357/s     |
| 700 per second, 10 min                                | 1    | 2.0 ms       | **5 ms**       | 9 ms           | 0          | 249/s           |
| 1,200 per second, 1 min                               | 3    | 3.8 - 4.3 ms | **22 - 81 ms** | 54 - 317 ms    | 0 - 0.6%   | 510 - 546/s     |
| 1,200 per second, 10 min                              | 1    | 27 ms        | **422 ms**     | 6.9 s          | 9.2%       | 531/s           |
| 1,200 per second, 1 min, no cache                     | 2    | 10 - 11 ms   | 223 - 276 ms   | 741 - 1,464 ms | 0.7 - 0.8% | 1,130 - 1,140/s |
| 1,200 per second, 1 min, starting with an empty cache | 2    | 6 - 8 ms     | 77 - 103 ms    | 157 - 707 ms   | 0.3 - 0.4% | 569 - 646/s     |

No redirect failed in these 12 runs, and every answered redirect was saved as exactly one click.

**The cache helps.** Without it, PostgreSQL reads about twice as much, and slow answers become slower.

## What is the limit?

A last test goes up in steps of one minute, until the answers get slow:

| Redirects per second | Median | 95% within | 99% within | Not sent |
| -------------------- | ------ | ---------- | ---------- | -------- |
| 800                  | 2.8 ms | 9 ms       | 16 ms      | 0        |
| 1,200                | 11 ms  | 336 ms     | 5.1 s      | 7.3%     |

So the limit of this laptop is between 800 and 1,200 per second. **The processor is the reason.** During the
10 minutes at 1,200 per second, Caddy used 113% of one core, PostgreSQL 107%, each API process 92%, Redis 28%
and the worker 10%. That is about 4.4 cores together, without k6. The laptop has 4, and each of them can work
on two things at once.

**The worker was not the problem.** The click queue was empty after each of these tests.

## When parts fail

At 800 redirects per second. The part fails in the middle of the test.

| Test                         | Runs | Redirects per run | Failed      | 95% within  | Clicks lost   |
| ---------------------------- | ---- | ----------------- | ----------- | ----------- | ------------- |
| One API process killed, 40 s | 3    | 32,001            | 0           | 10 - 15 ms  | 5 - 14        |
| Redis stopped, 60 s          | 2    | 48,001            | 0           | 23 - 31 ms  | 3,501 - 3,602 |
| Worker killed 5 times, 40 s  | 2    | 31,880 - 32,001   | 0           | 10 - 18 ms  | 0             |
| PostgreSQL restarted, 40 s   | 2    | 31,281 - 31,915   | 899 - 1,150 | 90 - 175 ms | 0             |

- **API process:** Caddy sends all requests to the other process. Only the clicks of the last moment are
  lost, because they were not in Redis yet.
- **Redis:** redirects continue with PostgreSQL alone. Each API process keeps up to 10,000 clicks in memory
  and drops the others.
- **Worker:** the clicks wait in Redis until it is back. No click is counted twice.
- **PostgreSQL:** links in the cache still work. The other requests fail until it is back.

## A problem that these tests found

Before 29 December 2026, a killed API process sometimes lost far more clicks: 9 to 3,480 in 7 runs.

- **Reason:** after 5 slow Redis answers in a row, the API skips Redis for 5 seconds, so that visitors do not
  wait. The clicks used the same connection, so they had to wait too, in the memory of the process.
- **Change:** clicks have their own connection to Redis, without this pause.
- **Check:** one overloaded run at 1,200 per second lost 1,423 clicks before the change, and one lost 22 after
  it.

## How far to trust these numbers

- The laptop itself changes from hour to hour. On 28 December 2026, the 10 minutes at 700 per second had 95%
  within 21 ms, not 5 ms. At 1,200 per second, it was 160 ms and 358 ms, not 422 ms.
- There were only 1 to 3 runs of each test. The ranges show the differences, but a new run can be outside.
- The failure tests ran below the limit. An overloaded system can lose more.
- For better numbers, k6 should run on a second computer, and the system on a server with more cores.

## Run it again

The tests use their own copy of the system with its own data. Stop the normal system first, so that it does
not disturb the numbers.

```
npm run load -- start
npm run load -- test warm-cache 1200 60
npm run load -- stop
```

After `test` come the name, the redirects per second and the seconds. The names are `warm-cache`, `no-cache`,
`empty-cache`, `limit`, `api-killed`, `redis-down`, `worker-killed` and `database-restart`. The last command
deletes the test links.
