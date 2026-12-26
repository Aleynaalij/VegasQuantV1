import { createHash } from "node:crypto";
import { assess, fingerprint, receiptBytes, type Context, type Pick, type Receipt } from "./oddsmaker-receipt.ts";
import { mapNbaResearchFixture, type NbaResearchPayload, type NbaFixtureSnapshot } from "./oddsmaker-nba-rehearsal.ts";

/** The caller is the separately administered verifier, never a publisher/client.
 *  A real service must obtain these records from independent authoritative sources
 *  and read the trusted registry/policy, not request bodies. No live adapter/client here.
 */
export type TrustedNbaSnapshot = NbaFixtureSnapshot & { observationFingerprint: string };
export function attestationPick(payload: NbaResearchPayload, source: TrustedNbaSnapshot): Pick {
  if (!/^[a-f0-9]{64}$/.test(source.observationFingerprint)) throw Error("Missing observation fingerprint");
  const mapped=mapNbaResearchFixture(payload,source);
  // Bind the immutable database observation content as well as its ID and whole RPC payload.
  return {...mapped,candidateId:createHash("sha256").update(JSON.stringify(["nba-attestation/v1",mapped.candidateId,source.observationFingerprint])).digest("hex")};
}
export function prepareNbaResearchAttestation(input:{
  payload:NbaResearchPayload; original:TrustedNbaSnapshot; latest:TrustedNbaSnapshot; receipt:Receipt;
  trustedContext:Omit<Context,"latestFingerprint"|"availabilityConfirmed">;
}): { ok:false; reason:string } | { ok:true; sql:readonly [string,string,string,string,Buffer,Buffer,string] } {
  try {
    if(input.trustedContext.enabled !== true) return {ok:false,reason:"ATTESTATION_NOT_ENABLED"};
    const pick=attestationPick(input.payload,input.original);
    const latest=attestationPick(input.payload,input.latest);
    const decision=assess(pick,input.receipt,{...input.trustedContext,latestFingerprint:fingerprint(latest),
      availabilityConfirmed:input.latest.availabilityConfirmed});
    if(!decision.allow || decision.mode!=="REVIEWED") return {ok:false,reason:decision.allow?"ATTESTATION_NOT_ENABLED":decision.reason};
    const key=input.trustedContext.reviewerKeys.get(input.receipt.keyId);
    if(!key) return {ok:false,reason:"UNTRUSTED_KEY"};
    const keyFingerprint=createHash("sha256").update(key.publicKey.export({type:"spki",format:"der"})).digest("hex");
    return {ok:true,sql:[JSON.stringify(input.payload),pick.subjectId,input.original.observationFingerprint,keyFingerprint,
      receiptBytes(input.receipt),Buffer.from(input.receipt.signature,"base64"),pick.availabilityVerifiedAt]};
  } catch { return {ok:false,reason:"ATTESTATION_INPUT_INVALID"}; }
}
