import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import * as swr from './mod.ts';

const mock_kv = () => {
	let store = new Map();

	return {
		store,
		put: mock.fn(async (key: string, value: unknown, metadata: object) => {
			store.set(key, { value, ...metadata });
			return true;
		}),
		get: mock.fn(async (key: string) => {
			return store.get(key)?.value;
		}),
		getWithMetadata: mock.fn(async (key: string) => {
			return store.get(key) ?? { value: undefined, metadata: {} };
		}),
	};
};

afterEach(() => {
	mock.restoreAll();
});

const context = {
	waitUntil: mock.fn(),
};

test('case', async () => {
	// preamble
	const binding = mock_kv();

	// ~> module scope
	const handler = mock.fn((slug: string) => slug);

	// ~> request bound
	const broker = swr.make(binding as any as KVNamespace, context as any as ExecutionContext);

	const getPosts: swr.Resource<typeof handler> = broker('posts', handler);

	// ~> where you need to use it
	assert.equal(await getPosts('my-slug'), 'my-slug');
	assert.equal(context.waitUntil.mock.callCount(), 1);
	assert.equal(handler.mock.callCount(), 1);
	assert.equal(binding.put.mock.callCount(), 1);
	assert.equal(binding.getWithMetadata.mock.callCount(), 1);

	assert.equal(await getPosts('my-slug'), 'my-slug');
	assert.equal(context.waitUntil.mock.callCount(), 1);
	assert.equal(handler.mock.callCount(), 1);
	assert.equal(binding.put.mock.callCount(), 1);
	assert.equal(binding.getWithMetadata.mock.callCount(), 2);
});

test('shouldnt call handler if time hasnt elapsed yet', async () => {
	let time = 0;
	const date_spy = mock.method(Date, 'now', () => time * 1000);
	const date_results = () => date_spy.mock.calls.map((c) => c.result);

	const binding = mock_kv();
	const handler = mock.fn((slug: string) => slug);

	const broker = swr.make(binding as any as KVNamespace, context as any as ExecutionContext);

	const getPosts = broker('posts', handler, {
		ttl: 5,
		maxTtl: 8,
	});

	assert.equal(await getPosts('my-slug'), 'my-slug');
	assert.deepEqual(date_results(), [0]);
	assert.equal(handler.mock.callCount(), 1);

	time = 1;

	assert.equal(await getPosts('my-slug'), 'my-slug');
	assert.deepEqual(date_results(), [0, 1000], 'date should stepped once more');
	assert.equal(handler.mock.callCount(), 1, 'handler should\nt have called');

	time = 5;

	assert.equal(await getPosts('my-slug'), 'my-slug');
	assert.deepEqual(date_results(), [0, 1000, 5000]);
	assert.equal(handler.mock.callCount(), 2, 'time elapsed, handler should have been called again');

	time = 7;

	assert.equal(await getPosts('my-slug'), 'my-slug');
	assert.deepEqual(date_results(), [0, 1000, 5000, 7000]);
	assert.equal(handler.mock.callCount(), 2, 'should still be cached');

	time = 13; // ttl + maxTtl

	assert.equal(await getPosts('my-slug'), 'my-slug');
	assert.deepEqual(date_results(), [0, 1000, 5000, 7000, 13000]);
	assert.equal(handler.mock.callCount(), 3, 'maxTtl exceeded, should call handler');
});

test('assures keys dont change', async () => {
	const binding = mock_kv();
	const handler = mock.fn((slug: string) => slug);
	const broker = swr.make(binding as any, context as any);

	const getPosts = broker('posts', handler);
	const data = await getPosts('my-slug');

	assert.equal(data, 'my-slug');
	assert.equal(handler.mock.callCount(), 1);
	assert.equal(binding.put.mock.callCount(), 1);
	assert.equal(
		binding.store.keys().next()?.value,
		'posts::f75db37be2bee57123bdb9b8655967bdf834c222',
	);
});
