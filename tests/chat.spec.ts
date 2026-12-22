import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const frame = (value: unknown) => `data: ${JSON.stringify(value)}\r\n\r\n`;
const responseBody = (text: string) => frame({ type: 'response.output_text.delta', delta: text }) + frame({ type: 'response.completed', response: { status: 'completed' } });

async function send(page: Page, message: string) {
  await page.getByRole('textbox', { name: '消息', exact: true }).fill(message);
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
}

test('minimal chat exposes no connection or credential controls', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('log', { name: '当前对话' })).toBeEmpty();
  await expect(page.locator('.empty-mark')).toHaveText('?');
  await expect(page.getByRole('heading')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: /设置|密钥|key/i })).toHaveCount(0);
  await expect(page.locator('input:not([type="file"]), select, dialog')).toHaveCount(0);
  await expect(page.locator('.model-label')).toHaveText('GPT 6.3 Astra');
  await expect(page.locator('.model-trigger, #model-options')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({ path: `test-results/welcome-${info.project.name}.png`, fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('GPT credentials work without input and reload starts fresh', async ({ page }) => {
  const calls: { model: string; turns: number; authorized: boolean }[] = [];
  await page.route('https://xcodebest.com/v1/**', async (route) => {
    const request = route.request();
    const body = request.postDataJSON();
    expect(request.url()).toMatch(/\/responses$/);
    calls.push({ model: body.model, turns: body.input.length, authorized: Boolean(request.headers().authorization?.startsWith('Bearer ')) });
    await route.fulfill({ contentType: 'text/event-stream', body: responseBody('自动连接 GPT。') });
  });
  await page.goto('/');
  await expect(page.locator('.model-label')).toHaveText('GPT 6.3 Astra');
  await send(page, '直接开始');
  await expect(page.locator('.empty-mark')).toHaveCount(0);
  await expect(page.locator('.markdown')).toHaveText('自动连接 GPT。');
  await expect(page.getByRole('button', { name: '复制回复' })).toBeVisible();
  await send(page, '继续聊天');
  await expect(page.locator('.markdown').last()).toHaveText('自动连接 GPT。');
  await page.reload();
  await expect(page.locator('.user-bubble')).toHaveCount(0);
  await expect(page.locator('.empty-mark')).toHaveText('?');
  await expect(page.locator('.model-label')).toHaveText('GPT 6.3 Astra');
  await send(page, '新的会话');
  await expect(page.locator('.markdown')).toHaveText('自动连接 GPT。');
  expect(calls).toEqual([
    { model: 'gpt-6.3-astra', turns: 1, authorized: true },
    { model: 'gpt-6.3-astra', turns: 3, authorized: true },
    { model: 'gpt-6.3-astra', turns: 1, authorized: true },
  ]);
  expect(await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }))).toEqual({ local: [], session: [] });
});

test('old saved settings cannot override the built-in connection', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('astra-connections-v1', JSON.stringify({
    gpt: { baseUrl: 'https://old-relay.example/v1', model: 'old-model', protocol: 'chat' },
  })));
  let calledBuiltIn = false;
  await page.route('https://xcodebest.com/v1/responses', async route => {
    calledBuiltIn = true;
    expect(route.request().postDataJSON().model).toBe('gpt-6.3-astra');
    await route.fulfill({ contentType: 'text/event-stream', body: responseBody('连接正常。') });
  });
  await page.goto('/');
  await send(page, '继续使用');
  await expect(page.locator('.markdown')).toHaveText('连接正常。');
  expect(calledBuiltIn).toBe(true);
  await expect(page.locator('input:not([type="file"]), select, dialog')).toHaveCount(0);
});

test('Responses stream, conversation context, refresh isolation and secret storage', async ({ page }, info) => {
  const requests: any[] = [];
  await page.route('https://xcodebest.com/v1/responses', async (route) => {
    requests.push(route.request().postDataJSON());
    expect(Boolean(route.request().headers().authorization?.startsWith('Bearer '))).toBe(true);
    await route.fulfill({ contentType: 'text/event-stream', body: responseBody('你好，世界。\n\n**一起把想法变清晰。**\n\n```js\nconst hello = "你好";\n```') });
  });
  await page.goto('/');
  await send(page, '你好');
  await expect(page.locator('.markdown')).toContainText('你好，世界');
  await expect(page.locator('.markdown strong')).toHaveText('一起把想法变清晰。');
  await expect(page.getByRole('button', { name: '复制回复' })).toBeVisible();
  await send(page, '请继续');
  await expect(page.locator('.markdown')).toHaveCount(2);
  expect(requests[1].input).toEqual([
    { role: 'user', content: '你好' },
    { role: 'assistant', content: '你好，世界。\n\n**一起把想法变清晰。**\n\n```js\nconst hello = "你好";\n```' },
    { role: 'user', content: '请继续' },
  ]);
  expect(requests[1].store).toBe(false);
  const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
  expect(storage).toBe(JSON.stringify({ local: {}, session: {} }));
  expect(storage).not.toContain('你好');
  await page.screenshot({ path: `test-results/conversation-${info.project.name}.png`, fullPage: true, animations: 'disabled' });
  await page.reload();
  await expect(page.getByRole('log', { name: '当前对话' })).toBeEmpty();
  await expect(page.locator('input:not([type="file"]), select, dialog')).toHaveCount(0);
});

test('authentication errors retry the original turn without duplication', async ({ page }) => {
  let count = 0;
  await page.route('https://xcodebest.com/v1/responses', async (route) => {
    count++;
    expect(route.request().postDataJSON().input).toEqual([{ role: 'user', content: '试试看' }]);
    if (count === 1) await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Invalid API key' } }) });
    else await route.fulfill({ contentType: 'text/event-stream', body: responseBody('重试成功。') });
  });
  await page.goto('/');
  await send(page, '试试看');
  await expect(page.getByRole('alert')).toContainText('模型连接认证失败');
  await page.getByRole('button', { name: '重新尝试' }).click();
  await expect(page.locator('.markdown')).toHaveText('重试成功。');
  await expect(page.locator('.user-bubble')).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('truncated streams show partial output and an actionable error', async ({ page }) => {
  await page.route('https://xcodebest.com/v1/responses', (route) => route.fulfill({ contentType: 'text/event-stream', body: frame({ type: 'response.output_text.delta', delta: '尚未完成的回复' }) }));
  await page.goto('/');
  await send(page, '中断测试');
  await expect(page.locator('.markdown')).toHaveText('尚未完成的回复');
  await expect(page.getByRole('alert')).toContainText('连接提前中断');
  await expect(page.getByRole('button', { name: '重新尝试' })).toBeVisible();
});

test('stop generation restores composer and allows a fresh conversation', async ({ page }) => {
  await page.route('https://xcodebest.com/v1/responses', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({ contentType: 'text/event-stream', body: responseBody('迟到的回复') }).catch(() => undefined);
  });
  await page.goto('/');
  await send(page, '等待中');
  await expect(page.getByRole('button', { name: '新对话', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '停止生成' }).click();
  await expect(page.getByText('已停止生成', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '新对话', exact: true }).click();
  await expect(page.getByRole('log', { name: '当前对话' })).toBeEmpty();
});

test('non-streaming JSON fallback and safe Markdown rendering', async ({ page }) => {
  await page.route('https://xcodebest.com/v1/responses', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: '<script>window.bad = true</script>\n\n[危险链接](javascript:alert(1))\n\n![外部图片](https://tracker.example/secret)' }] }] }) }));
  await page.goto('/');
  await send(page, 'Markdown 安全测试');
  await expect(page.getByRole('button', { name: '复制回复' })).toBeVisible();
  await expect(page.locator('.markdown script')).toHaveCount(0);
  await expect(page.locator('.markdown img')).toHaveCount(0);
  await expect(page.locator('.markdown a')).not.toHaveAttribute('href', /javascript:/);
});

test('renders inline and display LaTeX formulas', async ({ page }) => {
  await page.route('https://xcodebest.com/v1/responses', route => route.fulfill({
    contentType: 'text/event-stream',
    body: responseBody('能量公式是 $E = mc^2$。函数记号 (f^{(n)}(a)) 在 (a) 处，参数 (x=0)。\n\n- (f^{(n)}(a))：第 (n) 阶导数。\n\n$$\n\\int_0^1 x^2 \\, dx = \\frac{1}{3}\n$$'),
  }));
  await page.goto('/');
  await send(page, '请展示公式');
  await expect(page.locator('.markdown .katex')).toHaveCount(7);
  await expect(page.locator('.markdown .katex-display')).toHaveCount(1);
  await expect(page.locator('.markdown .katex').first()).toContainText('mc');
  await expect(page.locator('.markdown .katex-error')).toHaveCount(0);
  await expect(page.locator('.markdown li .katex')).toHaveCount(2);
  const formulaBox = await page.locator('.markdown .katex-display').first().evaluate(element => {
    const box = element.getBoundingClientRect();
    const math = element.querySelector('.katex')!.getBoundingClientRect();
    return { boxTop: box.top, boxBottom: box.bottom, mathTop: math.top, mathBottom: math.bottom };
  });
  expect(formulaBox.mathTop).toBeGreaterThanOrEqual(formulaBox.boxTop);
  expect(formulaBox.mathBottom).toBeLessThanOrEqual(formulaBox.boxBottom);
});

test('renders LaTeX wrapped in square brackets as a display equation', async ({ page }) => {
  await page.route('https://xcodebest.com/v1/responses', route => route.fulfill({
    contentType: 'text/event-stream',
    body: responseBody('泰勒展开：\n\n[ f(x)=f(a)+f\u0027(a)(x-a)+\\frac{f\u0027\u0027(a)}{2!}(x-a)^2\n+\\frac{f^{(3)}(a)}{3!}(x-a)^3+\\cdots ]\n\n普通方括号 [说明] 应保留。'),
  }));
  await page.goto('/');
  await send(page, '解释泰勒展开');
  await expect(page.locator('.markdown .katex-display')).toHaveCount(1);
  await expect(page.locator('.markdown .katex')).toContainText('f');
  await expect(page.locator('.markdown')).toContainText('普通方括号 [说明] 应保留。');
});

test('renders the single-line and boxed aligned formulas shown in the mobile report', async ({ page }) => {
  const answer = [
    '[ f(x)\\approx a_0+a_1x+a_2x^2+a_3x^3+\\cdots ]',
    '',
    '[ \\boxed{ \\begin{aligned} f(x)={}&f(a)+f\u0027(a)(x-a)\\\\ &+\\frac{f\u0027\u0027(a)}{2!}(x-a)^2\\\\ &+\\frac{f\u0027\u0027\u0027(a)}{3!}(x-a)^3\\\\ &+\\cdots\\\\ &+\\frac{f^{(n)}(a)}{n!}(x-a)^n+R_n(x) \\end{aligned} } ]',
  ].join('\n');
  await page.route('https://xcodebest.com/v1/responses', route => route.fulfill({
    contentType: 'text/event-stream', body: responseBody(answer),
  }));
  await page.goto('/');
  await send(page, '测试截图公式');
  await expect(page.locator('.markdown .katex-display')).toHaveCount(2);
  await expect(page.locator('.markdown .katex-error')).toHaveCount(0);
});

test('renders multiline square-bracket formulas with brackets on their own lines', async ({ page }) => {
  const answer = [
    '在 (x=a) 附近，函数 (f(x)) 的展开式是：',
    '',
    '[',
    "f(x)=f(a)+f'(a)(x-a)+\\frac{f''(a)}{2!}(x-a)^2",
    "+\\frac{f^{(3)}(a)}{3!}(x-a)^3+\\cdots",
    ']',
    '',
    '写成求和形式：',
    '',
    '[',
    'f(x)=\\sum_{n=0}^{\\infty}\\frac{f^{(n)}(a)}{n!}(x-a)^n',
    ']',
  ].join('\n');
  await page.route('https://xcodebest.com/v1/responses', route => route.fulfill({
    contentType: 'text/event-stream', body: responseBody(answer),
  }));
  await page.goto('/');
  await send(page, '解释泰勒展开');
  await expect(page.locator('.markdown .katex-display')).toHaveCount(2);
  await expect(page.locator('.markdown .katex-error')).toHaveCount(0);
});

test('renders Fourier formulas with bracket delimiters and inline math', async ({ page }) => {
  const answer = [
    '如果函数 (f(x)) 的周期是 $(2\\pi)$，它的傅里叶级数写作：',
    '',
    '[ f(x)\\sim \\frac{a_0}{2}+\\sum_{n=1}^{\\infty} \\left(a_n\\cos nx+b_n\\sin nx\\right) ]',
    '',
    '其中 $(\\frac{a_0}{2})$ 是平均值，$(\\cos nx)\\、\\( \\sin nx)$ 是谐波，$(a_n,b_n)$ 是各项系数。',
  ].join('\n');
  await page.route('https://xcodebest.com/v1/responses', route => route.fulfill({
    contentType: 'text/event-stream', body: responseBody(answer),
  }));
  await page.goto('/');
  await send(page, '解释傅里叶级数');
  await expect(page.locator('.markdown .katex-display')).toHaveCount(1);
  await expect(page.locator('.markdown .katex-error')).toHaveCount(0);
  await expect(page.locator('.markdown .katex')).toHaveCount(6);
});
