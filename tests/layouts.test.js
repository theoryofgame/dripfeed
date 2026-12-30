import fs from 'fs';
import layouts from '../modules/layouts.js';

const drMario = layouts._types['1p'].filter(({ file }) =>
	file.startsWith('drmario_')
);

describe('Dr Mario layouts on the renderers page', () => {
	it('finds them', () => {
		expect(drMario.length).toBeGreaterThan(0);
	});

	it.each(drMario.map(layout => [layout.file, layout]))(
		'%s has a title, a description and a screenshot',
		(file, { info, screenshot_uris }) => {
			expect(fs.existsSync(`public/views/1p/${file}.html`)).toBe(true);
			expect(info?.title).toBeTruthy();
			expect(info?.description).toBeTruthy();
			expect(screenshot_uris.length).toBeGreaterThan(0);
			screenshot_uris.forEach(uri => {
				expect(uri).toMatch(/^views\/1p\/drmario_[\w.]+\.webp$/);
			});
		}
	);
});
