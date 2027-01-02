import React from 'react';
import { View, TouchableOpacity } from 'react-native';
import { Wallet, CreditCard } from 'lucide-react-native';
import Text from './AppText';
import AddMoneyModal from './AddMoneyModal';

const green = '#B6FF00';
const amount = value => 'Rs. ' + value.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CafePaymentCards({ funds, total, selected, onSelect, locked, quoted }) {
  const inactive = funds.details?.status === 'INACTIVE';
  const balance = funds.isLoading ? null : funds.balance;
  const difference = balance == null ? null : (Math.round(balance * 100) - Math.round(total * 100)) / 100;
  return <View style={{ marginVertical: 16, gap: 10 }}>
    <Text className="font-bold text-white">Payment method</Text>
    {['wallet','online'].map(method => {
      const wallet = method === 'wallet';
      const active = selected === method;
      const Icon = wallet ? Wallet : CreditCard;
      const color = active ? green : '#888';
      return <TouchableOpacity key={method} disabled={locked || (wallet && inactive)} onPress={() => onSelect(method)}
        accessibilityRole="radio" accessibilityState={{ checked: active, disabled: !!locked || (wallet && inactive) }}
        style={{ flexDirection:'row', gap:10, padding:14, borderRadius:16, borderWidth:1,
          borderColor:active ? green : '#393939', backgroundColor:active ? '#161D0B' : '#111' }}>
        <Icon size={20} color={color} />
        <View style={{ flex:1, gap:4 }}>
          <Text className="text-sm font-bold text-white">{wallet ? 'FitPod Wallet' : 'PayHere Card Payment'}</Text>
          {wallet ? <>
            <Text className="text-xs text-[#ccc]">{inactive ? 'Wallet inactive. Wallet payments are unavailable.' : funds.isLoading ? 'Checking balance…' : balance == null ? 'Balance unavailable' : 'Available: '+amount(balance)}</Text>
            {difference != null && <Text style={{ fontSize:12, color:difference < 0 ? '#ffb887' : '#ccc' }}>
              {quoted ? '' : 'Estimated '}{difference < 0 ? 'Short by ' : 'Remaining: '}{amount(Math.abs(difference))}
            </Text>}
          </> : <Text className="text-xs text-[#ccc]">Pay securely by debit or credit card</Text>}
        </View>
        <View style={{ width:18,height:18,borderRadius:9,borderWidth:2,borderColor:color,alignItems:'center',justifyContent:'center' }}>
          {active && <View style={{ width:8,height:8,borderRadius:4,backgroundColor:green }} />}
        </View>
      </TouchableOpacity>;
    })}
    {selected === 'wallet' && !inactive && !locked && !funds.isLoading && <>
      {difference != null && difference < 0 && <>
        <Text style={{color:'#ffb887'}}>Insufficient funds</Text>
        <TouchableOpacity accessibilityRole="button" onPress={funds.handleAddMoney} className="rounded-xl bg-[#B6FF00] p-3">
          <Text className="text-center font-bold text-black">Top Up Wallet</Text>
        </TouchableOpacity>
      </>}
      <TouchableOpacity accessibilityRole="button" onPress={funds.loadWallet} className="py-3">
        <Text style={{color:green}}>Refresh balance</Text>
      </TouchableOpacity>
    </>}
    {!inactive && funds.addMoney.visible && <AddMoneyModal {...funds.addMoney} />}
  </View>;
}
