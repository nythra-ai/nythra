/**
 * Runs in <head> before a 3D page paints: the scene is only switched on when WebGL works.
 * Without it (or without JavaScript) the plain, readable layout stays, with no flash.
 */
export const SCENE_CHECK = `(function(){try{var c=document.createElement("canvas");var g=c.getContext("webgl2")||c.getContext("webgl");if(g){document.documentElement.dataset.scene="on";var l=g.getExtension("WEBGL_lose_context");if(l)l.loseContext();}}catch(e){}})();`;
