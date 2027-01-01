import {createHash,verify,type KeyObject} from "node:crypto";
import {fingerprint,receiptBytes,type Pick,type Receipt} from "./oddsmaker-receipt.ts";
import {pendingDigest,sourceProofBytes,verifySourceProof,type Pending,type ReviewProof,type SourcePolicy} from "./oddsmaker-intake.ts";
export function serializeBoundPending(p:Pending){
 return {id:p.id,kind:p.kind,publisher:p.publisher,payload:p.payload,pendingHash:pendingDigest(p),pickFingerprints:p.picks.map(fingerprint),submittedAt:p.submittedAt,fullPicks:p.picks};
}
// Independently administered verifier only. A real reader must reconstruct this
// Pending from the durable row, recompute the digest and match full versions.
export function prepareBoundProof(p:Pending,pick:Pick,review:Receipt,proof:ReviewProof,policy:SourcePolicy,now:string,registry:ReadonlyMap<string,{principal:string;key:KeyObject;revoked:boolean}>){
 const k=registry.get(review.keyId);
 if(!k||k.revoked||k.principal!==review.reviewerId||review.keyId!==proof.keyId||review.reviewerId!==proof.reviewerId||
  review.fingerprint!==fingerprint(pick)||proof.receiptId!==review.receiptId||review.verdict!==proof.decision||
  !verify(null,receiptBytes(review),k.key,Buffer.from(review.signature,"base64"))||Date.parse(review.expiresAt)<=Date.parse(now))throw Error("RECEIPT_LINEAGE_MISMATCH");
 const v=verifySourceProof(p,pick,proof,policy,now,registry);
 if(!v.valid||!v.effectiveExpiresAt)throw Error(v.reason);
 return {receiptId:review.receiptId,keyFingerprint:createHash("sha256").update(k.key.export({type:"spki",format:"der"})).digest("hex"),
  signature:proof.signature,signedBytes:sourceProofBytes(proof).toString("base64"),effectiveExpiresAt:new Date(Math.min(Date.parse(v.effectiveExpiresAt),Date.parse(review.expiresAt))).toISOString()};
}
