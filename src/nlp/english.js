// Everyday English words the spell-corrector must leave alone. Without this, a real word like
// "read" gets "corrected" to the nearest command word ("rear"), "cozy" to "copy", "wall" to "well".
// Only words NOT in this list (and not in the command vocabulary) are candidates for correction.

const WORDS = `
a about above across act actually add added adding after again against ago agree ahead air all allow almost alone along already also although always am amazing among amount an and angle another answer any anybody anymore anyone anything anyway anywhere apart appear area arm around arrange arranged as ask asked at away awesome
baby back bad bag ball bank bar base basic be beautiful because become bed been before begin behind being believe below beside best better between big bigger bit black blank block blue board body book both bottom box boy break bright bring broken brother brown build built busy but buy by
call called came can cannot car care carefully carry case cat cause center centre change cheap check child children choose circle city class clean clear close closer cloth clothes cold color colour come comfortable comfy coming common complete completely computer cool copy corner correct cost could count couple course cover cozy cosy create cross cup current cut cute
dark day dead deal dear decide decor decoration deep desk did different dim dinner direction dirty do does dog doing done door double down draw dream dress drink drive drop dry during
each early easy eat edge eight either else empty end enough enter entire even evening ever every everybody everyone everything exactly example except extra eye
face fact fall family far farther fast father favorite favourite feel feet few field fill final find fine finish fire first fit five fix flat floor fly follow food foot for forget form forward four free friend from front full fun funny further
game garden gave get getting girl give glad go goes going gone good got great green ground group grow guess guy
had hair half hall hand handle hang happen happy hard has have he head hear heart heavy held hello help her here high him his hit hold home hope hot hour house how huge
idea if important in inside instead into is it its itself
job join just
keep key kid kind kitchen knew know
lady land large last late later lay lazy lead learn least leave left leg less let letter level life lift light like line list listen little live living long look looking lose lot loud love low lower lunch
made main make making man many match matter may maybe me mean meant meet middle might mind minute miss modern moment money month more morning most mother move moved much music must my myself
name near nearly neat need needs never new next nice night nine no nobody none nor normal not nothing notice now number
of off office often oh ok okay old on once one only open or order other our out outside over own
page pair paper part party pass past people perfect person pick picture piece place plan play please plus point poor position possible pretty probably problem pull push put
quick quickly quiet quite
rather reach read reading ready real really reason red relax remember remove rest right ring rise road room round row run
said same sat save saw say school sea second see seem seen set seven several shall shape she shelf show side simple since sing sit sitting six size sleep sleeping slightly slow small smaller so some somebody someone something sometimes somewhere soon sorry sort sound space speak special spend spot spread square stand standing start stay step still stop store story straight street strong study stuff such suppose sure surface
table take talk tall tell ten than thank that the their them then there these they thing things think third this those though thought three through throw tidy time tiny to today together told too took top total touch toward towards tree true try trying turn twice two type
under understand until up upon us use used usual usually
very view
wait walk wall want warm was watch water way we wear week well went were what whatever when where whether which while white who whole why wide will window wish with within without wonder word work working world would write wrong
yeah year yellow yes yet you young your yourself
`;

export const ENGLISH = new Set(WORDS.split(/\s+/).filter(Boolean));
