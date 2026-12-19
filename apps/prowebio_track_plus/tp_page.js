'use strict';
/** tp_page.js - placeholder: replaced by the full centre-screen app. */
class Page {
    constructor(ctx, eng) { this.ctx = ctx; this.eng = eng; }
    start() {
        const ctx = this.ctx, eng = this.eng;
        ctx.loop('MAIN', 4, () => {
            const cv = ctx.canvas(1600, 520).clear('#05060a');
            const st = eng ? eng.status() : null;
            cv.text('Track+', 60, 120, 48, '#ffffff', { font: 'bold' });
            cv.text(st ? st.reasonText : 'Not started', 60, 200, 30, '#c0c4cc', { literal: true });
            return ctx.ui.image('MAIN_GFX', cv);
        });
    }
}
module.exports = { Page };
