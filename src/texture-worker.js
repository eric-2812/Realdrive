// Turns the web textures into the DDS files Assetto Corsa reads, off the main thread.
import { encodeDDS } from './core/dds.js';
import { encodeDDSDXT1, encodeDDSDXT5 } from './core/dxt.js';
import { HAS_ALPHA, canvas, drawTexture, isDrawn, textureUrl } from './ui/textures.js';

self.onmessage = async (e) => {
  const { names, base } = e.data;
  try {
    const textures = {}, transfer = [];
    const queue = names.slice();
    const one = async () => {
      while (queue.length) {
        const name = queue.shift();
        let dds;
        if (name === 'mask_r') dds = encodeDDS(new Uint8Array(64).map((_, i) => (i % 4 ? 0 : 255)), 4, 4, { weights: true }); // detail R only
        else {
          let c;
          if (isDrawn(name)) c = drawTexture(name);
          else {
            const res = await fetch(textureUrl(name, base));
            if (!res.ok) throw new Error(`Could not load texture ${name} (HTTP ${res.status})`);
            const bmp = await createImageBitmap(await res.blob());
            c = canvas(bmp.width, bmp.height);
            c.getContext('2d').drawImage(bmp, 0, 0);
            bmp.close();
          }
          const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          // The game expects normal maps with green pointing down.
          if (name.endsWith('_n')) for (let i = 1; i < px.length; i += 4) px[i] = 255 - px[i];
          dds = HAS_ALPHA.test(name) ? encodeDDSDXT5(px, c.width, c.height, { cutout: /^(tree_|leaf_|bush|railing|signs|tuft)/.test(name) }) : encodeDDSDXT1(px, c.width, c.height);
        }
        textures[`rd_${name}.dds`] = dds;
        transfer.push(dds.buffer);
      }
    };
    await Promise.all([one(), one(), one(), one()]);
    self.postMessage({ result: textures }, transfer);
  } catch (err) {
    self.postMessage({ error: err.message || String(err) });
  }
};
