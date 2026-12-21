import assert from 'node:assert/strict';
export function completion(output, [generated, distinct, depth]) {
	const counts =
		/(\d+) states generated, (\d+) distinct states found, (\d+) states left on queue\./.exec(
			output
		);
	const level = /The depth of the complete state graph search is (\d+)\./.exec(output);
	assert(
		counts && level && output.includes('Model checking completed. No error has been found.'),
		'incomplete search'
	);
	const result = {
		generated: Number(counts[1]),
		distinct: Number(counts[2]),
		queue: Number(counts[3]),
		depth: Number(level[1])
	};
	assert.equal(result.queue, 0, 'pending states');
	assert(
		result.generated >= generated && result.distinct >= distinct && result.depth >= depth,
		'insufficient coverage'
	);
	return result;
}
