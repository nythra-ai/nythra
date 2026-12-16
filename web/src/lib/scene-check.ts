/**
 * Runs in <head> before a 3D page paints: the scene is only switched on when WebGL runs on a
 * graphics card. Without WebGL, without JavaScript, or with WebGL drawn in software (no GPU:
 * SwiftShader, llvmpipe, Microsoft's basic renderer) the page keeps its no-3D view, with no flash.
 * Software WebGL is far too slow for these scenes: it froze the page (PageSpeed reported PAGE_HUNG).
 *
 * data-scene: "on" = 3D runs; "software" = WebGL without a GPU; unset = no WebGL or no JavaScript.
 * The scene may later set "off" (it failed) or "slow" (it could not keep up, see useFrameRateGuard).
 */
export const SCENE_CHECK = `(function(){try{var d=document.documentElement,c=document.createElement("canvas"),g=c.getContext("webgl2")||c.getContext("webgl");if(!g)return;var r=String(g.getParameter(g.RENDERER)||"");if(/^webkit webgl$/i.test(r)){var i=g.getExtension("WEBGL_debug_renderer_info");if(i)r=String(g.getParameter(i.UNMASKED_RENDERER_WEBGL)||r);}var l=g.getExtension("WEBGL_lose_context");if(l)l.loseContext();d.dataset.scene=/swiftshader|llvmpipe|softpipe|software|basic render/i.test(r)?"software":"on";}catch(e){}})();`;
