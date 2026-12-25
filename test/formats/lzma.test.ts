import assert from "node:assert/strict";
import { test } from "node:test";
import { decompressLzma } from "../../src/formats/lzma.ts";

/** Repeated text, runs of the same byte and numbers, so it uses every part of the format. */
function createContent() {
    const parts: Buffer[] = [];
    let seed = 7n;
    for (let i = 0; i < 120; i++) {
        seed = (seed * 1103515245n + 12345n) % 2n ** 31n;
        const number = Number(seed);
        const kind = (number >> 16) % 4;
        if (kind === 0) parts.push(Buffer.from("weapon_ak47\n"));
        else if (kind === 1) parts.push(Buffer.alloc((number >> 20) % 60, (number >> 8) % 256));
        else if (kind === 2) parts.push(Buffer.from(String(number)));
        else parts.push(Buffer.from([0, 1, 2]));
    }
    return Buffer.concat(parts);
}

const CONTENT = createContent();
/** The same content, compressed by Python with other settings each time. */
const COMPRESSED = [
    "XQAAAQAAO5lISXfMSXu0PPPxYlXY5qdEFiQhEH0hvSzj8C7MA/m2RMtbsVveMs/6rLT5pKN6kS+MEbyWRY4cMQC5eGBoh0pmHoECw6ZfTGl4EcHSHDoio+y9ZOX5qlHE5Y/si5dcmE5zXmEWFO+F2cvqkHEoisc97IdN9WiYXF3PGFwfGuh2ewksYzgYQMEg8homFNwzecv+VcM9ZZvHBq2KFfrsyNg0YkfoyJxEC4AP+7yyzAD+e9b9FAc439ZNlxBjb6Vu1f2mHJ+VhxEFcv2uWNZQRo9tu87IoQ3no6j18Z5cqsw0llKtXM+fj61tH2chRlk11VFJIjV5Go+z3vELPdHu+DdskhXXZj0wSHrWu9rk99ljZov1HB83dhH0R5taQMZp9FpuiWClDZZJH48eQqbd361neLsd3ZvuV33bkDHjDDD3ySwYyf8dTztySsDo7QtenwEUdB2bPUCd9l6GRlNQ35tqvwQ34N1ngR8xMUc2LCvfGvvA6rlT6UKPi6P99Q8daA==",
    "JAAAAQAAO5oTTk9RLtyzcBu326i8VbCZ7tb8jZX1RONY4sjorTgI6x82CJvHN2E/1RrR/+O4WVsSgT3gtrqM1aqpz838IrZRW1hoXzKnK3z0an4TNznWVcOTDPbqGfd+dqmKNaJZJ7EB/bOFHV+IhisnCs6O71QnMnA7BUoTL5T5AM59ldEvftJs28AwEa0tU2PAZexbdGJ69ID6X/ciP6lQkpdQylDJk0jIZz29fKCiPc0nqSVQVH5CHa32O9wUd1b2cE2ZeMlFkIXhiMsR8APqMNtW1FDv1plU1RScR/xtXuJicz9ejAByOBnlahRplWqukO1PEhLPq9YDvLMDk8voDUEZfTHYeDCzke0MRbLIWWGM9PJyuV6q7DX79YIjBhD4UCPgWGFGjm2DrqTkobuixOfxwFEBgTuWf4d/aRU47J7ZWvjjfmWRYneD4QN+AB6gEzPxxN5mA/2t7ZXcM09OGUddXtXaAU6++Ye3khdDBfVByidKDp5Xj2kXW4MmaU/UW55bFKTAP08Rj3+uIgwrBzjCJIn5OkUt8mqdpYZSnb7gGfZG3bwYwQFFdxWpUxTpxaf4MYZ1z9B/+HhJN8cBeE8WVpzVBexQeoYRa739yuev",
    "uAAAAQAAO5lIJzPMKZ6dw5rnq8l2JnvFXfv3UaBc9gde1Q66+tXv0sLnMq9M3hnXzMItDMsH/EWq3XWQTCfUaVkK8y6wXuOj/CtICCuHzlMZ/rYhCSqVpM/AUri7s+VDrf/ApMLbNLF+yVKjFcZY6bz1KhYF/zZsBWSdaXKmRFr/8/jL6UoSJtRhwxlnldUNh+xH+Q9gHEF+/Q7iBlH7r4kU5dFv58PkmET8Xa2tpqK1DAIIZ/8jkXJ4BHB38IDOHO9qcNkLyrS2XecL+gn0yTfl4E+0pJ60KI7YKw/GetmCxcwhq5AV2ZoJ1vJ+0i3yljJY4kfC+1GAMkEdItxOF+PAQWf08wQkUs9ql59eDYfRVk2o7A4cRclW1aE8rnEwrnJmZkEZzWMrfWU/4N2XARsmTs+7dKZjiESIsu9K8XzaV5mVJIpuIjtJE0AkCewf2rzsT4uFvdvqXOTGa2IUattG8rwsAWzLXOa2h8W78R5kF8vbckzKZyfc5H9Pygcdru8zG7uT0p7//0dLggA=",
].map(text => Buffer.from(text, "base64"));

const decompress = (data: Buffer, size = CONTENT.length) =>
    decompressLzma(data.subarray(0, 5), data.subarray(5), size);

test("decompresses with every setting", () => {
    for (const data of COMPRESSED) assert.deepEqual(decompress(data), CONTENT);
});

test("damaged data is an error or another content, never a hang", () => {
    const [data = Buffer.alloc(0)] = COMPRESSED;
    assert.throws(() => decompress(data.subarray(0, data.length / 2)), /damaged/);
    assert.throws(
        () => decompress(Buffer.concat([Buffer.from([225]), data.subarray(1)])),
        /damaged/,
    );
    for (let position = 5; position < data.length; position++) {
        const damaged = Buffer.from(data);
        damaged[position] = (damaged[position] as number) ^ 0xff;
        try {
            assert.equal(decompress(damaged).length, CONTENT.length);
        } catch (error) {
            assert.match(String(error), /damaged/);
        }
    }
});
