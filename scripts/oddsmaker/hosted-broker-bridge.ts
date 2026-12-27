import type {BrokerDispatchRequest,ScopedCredentialBroker} from "./protected-shadow-runner.ts";
import {brokerBridgeClient,brokerBridgeHandler} from "./scoped-broker-bridge.ts";
import {privateRpcClient,privateRpcServer} from "./private-authenticated-rpc.ts";
type Config=Parameters<typeof privateRpcClient>[0];
type Wire=Omit<BrokerDispatchRequest,"signal">;
type Result={ok:true;status:number;url:string;quota:Record<string,string>;body:string}|{ok:false;code:"BROKER_HELD_NO_RETRY"};
export function hostedBrokerClient(config:Config,endpoint:string):ScopedCredentialBroker{
 const exchange=privateRpcClient(config,endpoint);
 return brokerBridgeClient(async(wire,signal)=>{
  const r=await exchange(wire,signal) as Result;
  if(!r||r.ok!==true||typeof r.body!=="string"||r.body.length>12*1024*1024)return {ok:false,code:"BROKER_HELD_NO_RETRY"};
  return {...r,body:Buffer.from(r.body,"base64")};
 });
}
export function hostedBrokerServer(config:Config,broker:ScopedCredentialBroker){
 const handler=brokerBridgeHandler(broker);
 return privateRpcServer(config,async(body,signal)=>{
  const reply=await handler(body as Wire,signal);
  return reply.ok?{...reply,body:Buffer.from(reply.body).toString("base64")}:reply;
 });
}
