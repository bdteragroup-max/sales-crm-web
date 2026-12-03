import React, { useState, useEffect } from 'react';
import { Save, X, PhoneCall, Clock, Phone, MapPin, Edit2, Globe, ExternalLink } from 'lucide-react';
import { saveTelesaleData, updateTelesaleData, getCompanyFullHistory } from '@/app/actions/telesales';
import { searchCompanies, searchContacts, searchCompetitors } from '@/app/actions/sales';
import { getSalesEmployees } from '@/app/actions/user';
import Card from '@/app/sales/components/Card';
import InputField from '@/app/sales/components/InputField';
import SelectField from '@/app/sales/components/SelectField';
import { useOnlineLookup } from '@/app/lib/onlinePresenceClient';
// Removed MapPin import since it's combined above

interface NewTelesaleFormProps {
  userFullName?: string;
  branch?: string;
  initialData?: any;
  onSuccess?: () => void;
  onEditRecord?: (record: any) => void;
}

export default function NewTelesaleForm({ userFullName, branch = 'สำนักงานใหญ่', initialData, onSuccess, onEditRecord }: NewTelesaleFormProps) {
  const { getStatusByUserId, getStatusByName } = useOnlineLookup();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [formData, setFormData] = useState<any>({});
  const [companySuggestions, setCompanySuggestions] = useState<any[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [contactSuggestions, setContactSuggestions] = useState<any[]>([]);
  const [showContactSuggestions, setShowContactSuggestions] = useState(false);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [employees, setEmployees] = useState<any[]>([]);
  const [competitorSuggestions, setCompetitorSuggestions] = useState<any[]>([]);
  const [showCompetitorSuggestions, setShowCompetitorSuggestions] = useState(false);
  const [fullHistory, setFullHistory] = useState<any[]>([]);
  const [fullContacts, setFullContacts] = useState<any[]>([]);
  const [fullCompany, setFullCompany] = useState<any>(null);

  useEffect(() => {
    async function loadHistory() {
      if (selectedCompanyId) {
        try {
          const res = await getCompanyFullHistory(selectedCompanyId);
          setFullHistory(res.history || []);
          const contacts = res.contacts || [];
          setFullContacts(contacts);
          setFullCompany(res.company || null);
          
          if (contacts.length > 0) {
            setFormData((prev: any) => {
              const updates: any = {};
              if (!prev.contactPerson) updates.contactPerson = contacts[0].contactName || '';
              if (!prev.phoneNumber) updates.phoneNumber = contacts[0].mobilePhone || '';
              return Object.keys(updates).length > 0 ? { ...prev, ...updates } : prev;
            });
          }

          if (res.company) {
            setFormData((prev: any) => {
              const updates: any = {};
              if (!prev.website && res.company.website) updates.website = res.company.website;
              if (!prev.googleMapUrl && res.company.googleMapUrl) updates.googleMapUrl = res.company.googleMapUrl;
              return Object.keys(updates).length > 0 ? { ...prev, ...updates } : prev;
            });
          }
        } catch (error) {
          console.error("Failed to load company history", error);
        }
      } else {
        setFullHistory([]);
        setFullContacts([]);
        setFullCompany(null);
      }
    }
    loadHistory();
  }, [selectedCompanyId]);

  const formatExternalUrl = (url?: string) => {
    if (!url) return '';
    const trimmed = url.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    return `https://${trimmed}`;
  };

  const formatDateForInput = (date: any) => {
    if (!date) return '';
    const d = new Date(date);
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  };

  const formatDateTimeForInput = (date: any) => {
    if (!date) return '';
    const d = new Date(date);
    const dateStr = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    const timeStr = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
    return `${dateStr}T${timeStr}`;
  };

  useEffect(() => {
    if (initialData) {
      setFormData({
        callDate: formatDateForInput(initialData.callDate),
        callStatus: initialData.callStatus || '',
        callOutcome: initialData.callOutcome || '',
        companyName: initialData.company?.companyName || '',
        contactPerson: initialData.contactPerson || initialData.company?.contacts?.[0]?.contactName || '',
        phoneNumber: initialData.phoneNumber || initialData.company?.contacts?.[0]?.mobilePhone || '',
        website: initialData.company?.website || '',
        googleMapUrl: initialData.company?.googleMapUrl || '',
        customerType: initialData.company?.customerType || 'USER',
        customerStatus: initialData.company?.customerStatus || 'ลูกค้าใหม่',
        forwardTo: initialData.forwardTo || '',
        conversationSummary: initialData.conversationSummary || '',
        needsOrProblems: initialData.needsOrProblems || '',
        meetingObjective: initialData.meetingObjective || '',
        competitorName: initialData.competitorName || '',
        competitorPrice: initialData.competitorPrice || '',
        competitorPromotion: initialData.competitorPromotion || '',
        callbackAt: formatDateTimeForInput(initialData.callbackAt),
        visitDate: formatDateTimeForInput(initialData.visitDate),
        marketingLeadId: initialData.marketingLeadId || '',
      });
      setSelectedCompanyId(initialData.companyId || initialData.company?.id || null);
    } else {
      setFormData({});
      setSelectedCompanyId(null);
    }
  }, [initialData]);

  useEffect(() => {
    async function loadEmployees() {
      const data = await getSalesEmployees();
      setEmployees(data);
    }
    loadEmployees();
  }, []);

  const handleInputChange = (e: any) => {
    const { name, value } = e.target;
    setFormData((prev: any) => ({ ...prev, [name]: value }));
  };

  const standardObjectives = ['นำเสนอสินค้า', 'ตรวจสอบหน้างาน', 'ส่งมอบสินค้า', 'ติดตามงาน'];

  const getObjectiveValues = () => {
    const val = formData.meetingObjective || '';
    if (!val) return { selectVal: '', detailVal: '' };
    if (standardObjectives.includes(val)) return { selectVal: val, detailVal: '' };

    // Check if it matches "อื่นๆ (detail)"
    const match = val.match(/^อื่นๆ \((.*)\)$/);
    if (match) {
      return { selectVal: 'อื่นๆ', detailVal: match[1] };
    }
    if (val === 'อื่นๆ') {
      return { selectVal: 'อื่นๆ', detailVal: '' };
    }
    return { selectVal: 'อื่นๆ', detailVal: val };
  };

  const { selectVal, detailVal } = getObjectiveValues();

  const handleObjectiveSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === 'อื่นๆ') {
      setFormData((prev: any) => ({
        ...prev,
        meetingObjective: detailVal ? `อื่นๆ (${detailVal})` : 'อื่นๆ'
      }));
    } else {
      setFormData((prev: any) => ({
        ...prev,
        meetingObjective: val
      }));
    }
  };

  const handleObjectiveDetailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setFormData((prev: any) => ({
      ...prev,
      meetingObjective: val ? `อื่นๆ (${val})` : 'อื่นๆ'
    }));
  };

  const handleCompanySearch = async (query: string) => {
    setFormData((prev: any) => ({ ...prev, companyName: query }));
    if (query.length >= 2) {
      const results = await searchCompanies(query);
      setCompanySuggestions(results);
      setShowSuggestions(results.length > 0);
    } else {
      setCompanySuggestions([]);
      setShowSuggestions(false);
    }
  };

  const handleCompanySelect = (company: any) => {
    setFormData((prev: any) => ({
      ...prev,
      companyName: company.companyName,
      customerType: company.customerType || 'USER',
      customerStatus: company.customerStatus || 'ลูกค้าเก่า',
      website: company.website || prev.website || '',
      googleMapUrl: company.googleMapUrl || prev.googleMapUrl || '',
    }));
    setSelectedCompanyId(company.id);
    setShowSuggestions(false);
  };

  const handleContactSearch = async (query: string) => {
    setFormData((prev: any) => ({ ...prev, contactPerson: query }));
    if (query.length >= 1) {
      const results = await searchContacts(query, selectedCompanyId || undefined);
      setContactSuggestions(results);
      setShowContactSuggestions(results.length > 0);
    } else {
      setContactSuggestions([]);
      setShowContactSuggestions(false);
    }
  };

  const handleContactSelect = (contact: any) => {
    setFormData((prev: any) => ({
      ...prev,
      contactPerson: contact.contactName,
      phoneNumber: contact.mobilePhone || prev.phoneNumber,
      // If contact has a company and we don't have one selected, fill it
      ...(!selectedCompanyId && contact.company ? {
        companyName: contact.company.companyName,
        customerType: contact.company.customerType || 'USER',
        customerStatus: contact.company.customerStatus || 'ลูกค้าเก่า',
        website: contact.company.website || prev.website || '',
        googleMapUrl: contact.company.googleMapUrl || prev.googleMapUrl || '',
      } : {})
    }));
    if (contact.company) setSelectedCompanyId(contact.company.id);
    setShowContactSuggestions(false);
  };

  const handleCompetitorSearch = async (query: string) => {
    setFormData((prev: any) => ({ ...prev, competitorName: query }));
    if (query.length >= 1) {
      const results = await searchCompetitors(query);
      setCompetitorSuggestions(results);
      setShowCompetitorSuggestions(results.length > 0);
    } else {
      setCompetitorSuggestions([]);
      setShowCompetitorSuggestions(false);
    }
  };

  const handleCompetitorSelect = (competitor: any) => {
    setFormData((prev: any) => ({
      ...prev,
      competitorName: competitor.name,
      competitorPrice: competitor.price || prev.competitorPrice,
      competitorPromotion: competitor.promotion || prev.competitorPromotion,
    }));
    setShowCompetitorSuggestions(false);
  };

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setMessage('');

    const form = new FormData(e.currentTarget);
    let res;
    
    if (initialData?.id) {
      res = await updateTelesaleData(initialData.id, form);
    } else {
      res = await saveTelesaleData(form);
    }
    
    if (res.success) {
      setMessage(initialData ? 'แก้ไขข้อมูลเรียบร้อยแล้ว' : 'บันทึกข้อมูลเรียบร้อยแล้ว');
      if (!initialData) {
        (e.target as HTMLFormElement).reset();
        setFormData({});
      }
      if (onSuccess) {
        setTimeout(onSuccess, 1500);
      }
    } else {
      setMessage(res.error || 'เกิดข้อผิดพลาด');
    }
    setIsSubmitting(false);
  }

  const renderDateTimeField = (name: string, label: string) => {
    const dt = formData[name] || '';
    const datePart = dt ? dt.split('T')[0] : '';
    const timePart = dt ? dt.split('T')[1] : '';
    const h = timePart ? timePart.split(':')[0] : '09';
    const m = timePart ? timePart.split(':')[1] : '00';

    return (
      <div className="flex flex-col md:flex-row md:items-center gap-1.5 md:gap-4 w-full">
        <label className="w-full md:w-1/3 text-left md:text-right text-xs md:text-sm font-semibold md:font-medium text-slate-500 md:text-gray-600 ml-1 md:ml-0 shrink-0">
          {label}
        </label>
        <div className="flex-1 flex items-center gap-1.5 w-full min-w-0">
          <input 
            type="date" 
            value={datePart}
            onChange={(e) => {
              const newDate = e.target.value;
              if (!newDate) {
                setFormData((prev: any) => ({ ...prev, [name]: '' }));
              } else {
                setFormData((prev: any) => ({ ...prev, [name]: `${newDate}T${h}:${m}` }));
              }
            }}
            className="w-1/2 border border-slate-200 rounded-xl p-2.5 text-sm outline-none bg-white hover:border-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10 transition-all duration-200 min-w-0"
          />
          <div className="w-1/2 flex items-center gap-1 min-w-0">
            <select 
              value={dt ? h : ''}
              onChange={(e) => {
                const newH = e.target.value;
                if (datePart) {
                  setFormData((prev: any) => ({ ...prev, [name]: `${datePart}T${newH}:${m}` }));
                }
              }}
              className="flex-1 border border-slate-200 rounded-xl p-2.5 text-sm outline-none bg-white hover:border-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10 transition-all duration-200 text-center px-1 min-w-0"
            >
              <option value="" disabled>ชม.</option>
              {Array.from({length: 24}).map((_, i) => {
                const val = i.toString().padStart(2, '0');
                return <option key={val} value={val}>{val}</option>;
              })}
            </select>
            <span className="self-center font-bold text-gray-400">:</span>
            <select 
              value={dt ? m : ''}
              onChange={(e) => {
                const newM = e.target.value;
                if (datePart) {
                  setFormData((prev: any) => ({ ...prev, [name]: `${datePart}T${h}:${newM}` }));
                }
              }}
              className="flex-1 border border-slate-200 rounded-xl p-2.5 text-sm outline-none bg-white hover:border-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10 transition-all duration-200 text-center px-1 min-w-0"
            >
              <option value="" disabled>นาที</option>
              {Array.from({length: 60}).map((_, i) => {
                const val = i.toString().padStart(2, '0');
                return <option key={val} value={val}>{val}</option>;
              })}
            </select>
          </div>
          <input type="hidden" name={name} value={dt} />
        </div>
      </div>
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {formData.marketingLeadId && (
        <input type="hidden" name="marketingLeadId" value={formData.marketingLeadId} />
      )}
      {/* ── Action Bar ── */}
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <button
          type="submit"
          disabled={isSubmitting}
          className="bg-brand-red hover:bg-red-700 text-white px-6 py-3 rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg shadow-red-200 transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:scale-100"
        >
          <Save size={18} />
          {isSubmitting ? 'กำลังบันทึก...' : (initialData ? 'ยืนยันการแก้ไข' : 'บันทึกข้อมูล')}
        </button>
        <button 
          type="button" 
          onClick={() => {
            if (initialData) onSuccess?.();
            else {
              setFormData({});
              setMessage('');
            }
          }}
          className="bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 px-6 py-3 rounded-xl text-sm font-bold flex items-center gap-2 shadow-sm transition-all"
        >
          <X size={18} />
          {initialData ? 'ยกเลิก' : 'ล้างข้อมูล'}
        </button>
        {message && (
          <div className="text-sm font-bold px-4 py-2.5 rounded-xl bg-green-50 text-green-700 border border-green-100 ml-auto animate-in fade-in slide-in-from-right-4">
            {message}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Left Column */}
        <div className="space-y-6">
          <Card title="ข้อมูลการโทร">
            <div className="space-y-4">
              <InputField name="callDate" label="วันที่โทร :" type="date" required value={formData.callDate || ''} onChange={handleInputChange} />
              <SelectField name="callStatus" label="การรับสาย :" options={['รับสาย', 'ไม่รับสาย', 'สายไม่ว่าง', 'ฝากข้อความ']} value={formData.callStatus} onChange={handleInputChange} />
              <SelectField name="callOutcome" label="ผลลัพธ์ (Outcome) :" options={['สนใจ', 'ไม่สนใจ', 'ขอข้อมูลเพิ่มเติม', 'นัดหมายสำเร็จ', 'ติดตามภายหลัง']} value={formData.callOutcome} onChange={handleInputChange} />
            </div>
          </Card>

          <Card title="สรุปและนัดหมาย">
            <div className="space-y-4">
              <div className="flex items-start gap-4">
                <label className="w-1/3 text-sm font-medium text-gray-600 text-right mt-2.5">เนื้อหาที่พูดคุย :</label>
                <textarea 
                  name="conversationSummary" 
                  rows={3} 
                  value={formData.conversationSummary || ''} 
                  onChange={handleInputChange} 
                  className="flex-1 border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-brand-red/20 focus:border-brand-red outline-none bg-white transition-all"
                  placeholder="สรุปรายละเอียดการพูดคุย..."
                ></textarea>
              </div>
              <div className="flex items-start gap-4">
                <label className="w-1/3 text-sm font-medium text-gray-600 text-right mt-2.5">สิ่งที่ลูกค้าต้องการ :</label>
                <textarea 
                  name="needsOrProblems" 
                  rows={3} 
                  value={formData.needsOrProblems || ''} 
                  onChange={handleInputChange} 
                  className="flex-1 border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-brand-red/20 focus:border-brand-red outline-none bg-white transition-all"
                  placeholder="ระบุสิ่งที่ลูกค้าต้องการ / ปัญหา..."
                ></textarea>
              </div>
              {renderDateTimeField('callbackAt', 'นัดโทรกลับ :')}
              <SelectField 
                name="meetingObjectiveSelect" 
                label="วัตถุประสงค์เข้าพบ :" 
                options={['นำเสนอสินค้า', 'ตรวจสอบหน้างาน', 'ส่งมอบสินค้า', 'ติดตามงาน', 'อื่นๆ']} 
                value={selectVal} 
                onChange={handleObjectiveSelectChange} 
              />
              {selectVal === 'อื่นๆ' && (
                <InputField 
                  name="meetingObjectiveDetail" 
                  label="ระบุวัตถุประสงค์อื่นๆ :" 
                  type="text" 
                  placeholder="กรอกวัตถุประสงค์เข้าพบ..." 
                  value={detailVal} 
                  onChange={handleObjectiveDetailChange} 
                  required
                />
              )}
              <input type="hidden" name="meetingObjective" value={formData.meetingObjective || ''} />
              {renderDateTimeField('visitDate', 'วันนัดเข้าพบ (Visit Date) :')}
            </div>
          </Card>
        </div>

        {/* Right Column */}
        <div className="space-y-6">
          <Card title="ข้อมูลลูกค้า / บริษัท">
            <div className="space-y-4">
              <div className="flex items-center gap-4 relative">
                <label className="w-1/3 text-sm font-medium text-gray-600 text-right">ชื่อบริษัท / บุคคล : <span className="text-red-500">*</span></label>
                <div className="flex-1 relative">
                  <input 
                    name="companyName"
                    type="text"
                    required
                    autoComplete="off"
                    value={formData.companyName || ''}
                    onChange={(e) => handleCompanySearch(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none transition-all duration-200 bg-white hover:border-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10 focus:shadow-sm focus:scale-[1.01]"
                    placeholder="พิมพ์ชื่อบริษัทเพื่อค้นหา..."
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  />
                  {showSuggestions && (
                    <div className="absolute z-50 w-full mt-2 bg-white border border-slate-100 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 backdrop-blur-xl">
                      {companySuggestions.length > 0 ? (
                        companySuggestions.map((company) => (
                          <button
                            key={company.id}
                            type="button"
                            onClick={() => handleCompanySelect(company)}
                            className="w-full text-left px-5 py-4 text-sm hover:bg-red-50 transition-colors flex flex-col gap-1 border-b border-slate-50 last:border-0"
                          >
                            <span className="font-bold text-slate-900">{company.companyName}</span>
                            <span className="text-xs text-slate-500 flex items-center gap-2">
                              <MapPin size={12} /> {company.province || 'ไม่ระบุจังหวัด'}
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="px-5 py-8 text-center">
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">ไม่พบข้อมูลบริษัท</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-4 relative">
                <label className="w-1/3 text-sm font-medium text-gray-600 text-right">ผู้ติดต่อ :</label>
                <div className="flex-1 relative">
                  <input 
                    name="contactPerson"
                    type="text"
                    autoComplete="off"
                    value={formData.contactPerson || ''}
                    onChange={(e) => handleContactSearch(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none transition-all duration-200 bg-white hover:border-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10 focus:shadow-sm focus:scale-[1.01]"
                    placeholder="พิมพ์ชื่อผู้ติดต่อ..."
                    onBlur={() => setTimeout(() => setShowContactSuggestions(false), 200)}
                  />
                  {showContactSuggestions && (
                    <div className="absolute z-50 w-full mt-2 bg-white border border-slate-100 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 backdrop-blur-xl">
                      {contactSuggestions.length > 0 ? (
                        contactSuggestions.map((contact) => (
                          <button
                            key={contact.id}
                            type="button"
                            onClick={() => handleContactSelect(contact)}
                            className="w-full text-left px-5 py-4 text-sm hover:bg-red-50 transition-colors flex flex-col gap-1 border-b border-slate-50 last:border-0"
                          >
                            <span className="font-bold text-slate-900">{contact.contactName}</span>
                            <span className="text-xs text-slate-500 flex items-center gap-2">
                              {contact.company?.companyName || 'ไม่ระบุบริษัท'} {contact.mobilePhone && `| ${contact.mobilePhone}`}
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="px-5 py-8 text-center">
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">ไม่พบข้อมูลผู้ติดต่อ</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <InputField name="phoneNumber" label="เบอร์โทรศัพท์ :" type="tel" placeholder="0xx-xxx-xxxx" value={formData.phoneNumber || ''} onChange={handleInputChange} />

              {/* เว็บไซต์ (Website) */}
              <div className="flex flex-col md:flex-row md:items-center gap-1.5 md:gap-4 w-full">
                <label className="w-full md:w-1/3 text-left md:text-right text-xs md:text-sm font-semibold md:font-medium text-slate-500 md:text-gray-600 ml-1 md:ml-0 shrink-0">
                  เว็บไซต์ (Website) :
                </label>
                <div className="flex-1 flex items-center gap-2 min-w-0">
                  <div className="relative flex-1 min-w-0">
                    <input 
                      name="website"
                      type="text" 
                      placeholder="เช่น www.example.com หรือ https://..." 
                      value={formData.website || ''} 
                      onChange={handleInputChange} 
                      className="w-full border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none transition-all duration-200 bg-white hover:border-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10 focus:shadow-sm"
                    />
                    <Globe className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={16} />
                  </div>
                  {formData.website?.trim() && (
                    <a
                      href={formatExternalUrl(formData.website)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-600 hover:text-blue-700 border border-blue-200 rounded-xl text-xs font-semibold shadow-sm transition-all duration-200 shrink-0"
                      title="เปิดเว็บไซต์ในแท็บใหม่"
                    >
                      <ExternalLink size={14} />
                      <span className="hidden sm:inline">เปิดเว็บ</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Google Maps Location */}
              <div className="flex flex-col md:flex-row md:items-center gap-1.5 md:gap-4 w-full">
                <label className="w-full md:w-1/3 text-left md:text-right text-xs md:text-sm font-semibold md:font-medium text-slate-500 md:text-gray-600 ml-1 md:ml-0 shrink-0">
                  Google Maps :
                </label>
                <div className="flex-1 flex items-center gap-2 min-w-0">
                  <div className="relative flex-1 min-w-0">
                    <input 
                      name="googleMapUrl"
                      type="text" 
                      placeholder="เช่น https://maps.app.goo.gl/..." 
                      value={formData.googleMapUrl || ''} 
                      onChange={handleInputChange} 
                      className="w-full border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none transition-all duration-200 bg-white hover:border-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10 focus:shadow-sm"
                    />
                    <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-red-500 pointer-events-none" size={16} />
                  </div>
                  {formData.googleMapUrl?.trim() ? (
                    <a
                      href={formatExternalUrl(formData.googleMapUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-red-50 hover:bg-red-100 text-red-600 hover:text-red-700 border border-red-200 rounded-xl text-xs font-semibold shadow-sm transition-all duration-200 shrink-0"
                      title="เปิดพิกัดแผนที่ Google Maps ในแท็บใหม่"
                    >
                      <ExternalLink size={14} />
                      <span className="hidden sm:inline">เปิดแผนที่</span>
                    </a>
                  ) : formData.companyName?.trim() ? (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formData.companyName.trim())}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-800 border border-slate-200 rounded-xl text-xs font-medium transition-all duration-200 shrink-0"
                      title="ค้นหาชื่อบริษัทนี้บน Google Maps ในแท็บใหม่"
                    >
                      <ExternalLink size={14} />
                      <span className="hidden sm:inline">ค้นหาในแมพ</span>
                    </a>
                  ) : null}
                </div>
              </div>

              <hr className="border-gray-100" />
              <SelectField name="customerType" label="ประเภทลูกค้า :" options={['USER', 'MAKER', 'TRADING', 'อื่นๆ']} value={formData.customerType} onChange={handleInputChange} />
              <SelectField name="customerStatus" label="สถานะลูกค้า :" options={['ลูกค้าใหม่', 'ลูกค้าเก่า', 'ลูกค้าเป้าหมาย']} value={formData.customerStatus} onChange={handleInputChange} />
              {(() => {
                const sortedEmps = [...employees].sort((a, b) => {
                  const sa = getStatusByUserId(a.userId) || getStatusByName(a.fullName);
                  const sb = getStatusByUserId(b.userId) || getStatusByName(b.fullName);
                  const ra = sa === 'active' ? 0 : sa === 'idle' ? 1 : 2;
                  const rb = sb === 'active' ? 0 : sb === 'idle' ? 1 : 2;
                  if (ra !== rb) return ra - rb;
                  return (a.fullName || '').localeCompare(b.fullName || '', 'th');
                });
                const activeNames = sortedEmps.map((e) => e.fullName);
                const labels: Record<string, string> = {};
                for (const e of sortedEmps) {
                  const st = getStatusByUserId(e.userId) || getStatusByName(e.fullName);
                  if (st === 'active') labels[e.fullName] = `🟢 ${e.fullName} (ออนไลน์)`;
                  else if (st === 'idle') labels[e.fullName] = `🟡 ${e.fullName} (ค้างจอ)`;
                }
                const allOpts =
                  initialData && formData.forwardTo && !activeNames.includes(formData.forwardTo)
                    ? [formData.forwardTo, ...activeNames]
                    : activeNames;
                if (initialData && formData.forwardTo && !activeNames.includes(formData.forwardTo)) {
                  labels[formData.forwardTo] = `${formData.forwardTo} (พ้นสภาพ)`;
                }
                return (
                  <SelectField
                    name="forwardTo"
                    label="งานส่งต่อให้ :"
                    options={allOpts}
                    optionLabels={labels}
                    value={formData.forwardTo}
                    onChange={handleInputChange}
                  />
                );
              })()}
            </div>
          </Card>

          <Card title="ข้อมูลคู่แข่ง">
            <div className="space-y-4">
              <div className="flex items-center gap-4 relative">
                <label className="w-1/3 text-sm font-medium text-gray-600 text-right">ชื่อคู่แข่ง :</label>
                <div className="flex-1 relative">
                  <input 
                    name="competitorName"
                    type="text"
                    autoComplete="off"
                    value={formData.competitorName || ''}
                    onChange={(e) => handleCompetitorSearch(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none transition-all duration-200 bg-white hover:border-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-500/10 focus:shadow-sm focus:scale-[1.01]"
                    placeholder="พิมพ์ชื่อคู่แข่ง..."
                    onBlur={() => setTimeout(() => setShowCompetitorSuggestions(false), 200)}
                  />
                  {showCompetitorSuggestions && (
                    <div className="absolute z-50 w-full mt-2 bg-white border border-slate-100 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 backdrop-blur-xl">
                      {competitorSuggestions.length > 0 ? (
                        competitorSuggestions.map((competitor) => (
                          <button
                            key={competitor.id}
                            type="button"
                            onClick={() => handleCompetitorSelect(competitor)}
                            className="w-full text-left px-5 py-4 text-sm hover:bg-red-50 transition-colors flex flex-col gap-1 border-b border-slate-50 last:border-0"
                          >
                            <span className="font-bold text-slate-900">{competitor.name}</span>
                            <span className="text-xs text-gray-400">
                              {competitor.price ? `ราคามาตรฐาน: ${competitor.price.toLocaleString()} บาท` : 'ไม่ระบุราคา'}
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="px-5 py-8 text-center">
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">ไม่พบข้อมูลคู่แข่ง</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <InputField name="competitorPrice" label="ราคาคู่แข่ง (บาท) :" type="number" value={formData.competitorPrice || ''} onChange={handleInputChange} />
              <InputField name="competitorPromotion" label="โปรโมชั่นคู่แข่ง :" type="text" value={formData.competitorPromotion || ''} onChange={handleInputChange} />
            </div>
          </Card>
        </div>
      </div>

      {/* ── History & Data Section ── */}
      {selectedCompanyId && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-8 bg-slate-50/50 p-6 rounded-3xl border border-brand-red/20 shadow-sm">
          {/* Detailed Company Info Card */}
          <Card title="ข้อมูลบริษัทโดยละเอียด">
            <div className="flex-1 overflow-y-auto max-h-[300px] pr-2 flex flex-col gap-3 custom-scrollbar text-sm">
              {fullCompany ? (
                <div className="space-y-2">
                  <div className="flex flex-col"><span className="text-xs text-gray-500 font-bold">ชื่อบริษัท</span><span className="font-medium text-slate-800">{fullCompany.companyName}</span></div>
                  {fullCompany.taxId && <div className="flex flex-col"><span className="text-xs text-gray-500 font-bold">เลขประจำตัวผู้เสียภาษี</span><span className="font-medium text-slate-800">{fullCompany.taxId}</span></div>}
                  {fullCompany.branchOrHeadOffice && <div className="flex flex-col"><span className="text-xs text-gray-500 font-bold">สาขา / สำนักงานใหญ่</span><span className="font-medium text-slate-800">{fullCompany.branchOrHeadOffice}</span></div>}
                  {(fullCompany.address || fullCompany.province) && (
                    <div className="flex flex-col">
                      <span className="text-xs text-gray-500 font-bold">ที่อยู่</span>
                      <span className="font-medium text-slate-800">
                        {fullCompany.address} {fullCompany.subDistrict} {fullCompany.district} {fullCompany.province} {fullCompany.postalCode}
                      </span>
                    </div>
                  )}
                  {fullCompany.businessType && <div className="flex flex-col"><span className="text-xs text-gray-500 font-bold">ประเภทธุรกิจ</span><span className="font-medium text-slate-800">{fullCompany.businessType}</span></div>}
                  {fullCompany.customerType && <div className="flex flex-col"><span className="text-xs text-gray-500 font-bold">ประเภทลูกค้า</span><span className="font-medium text-slate-800">{fullCompany.customerType}</span></div>}
                  {fullCompany.customerStatus && <div className="flex flex-col"><span className="text-xs text-gray-500 font-bold">สถานะลูกค้า</span><span className="font-medium text-slate-800">{fullCompany.customerStatus}</span></div>}
                </div>
              ) : (
                <div className="text-center text-xs font-bold text-slate-400 py-8">ไม่พบข้อมูลบริษัท</div>
              )}
            </div>
          </Card>

          <Card title="ประวัติการติดต่อทั้งหมด (History)">
            <div className="flex-1 overflow-y-auto max-h-[300px] pr-2 flex flex-col gap-4 custom-scrollbar">
              {fullHistory.length === 0 ? (
                <div className="text-center text-xs font-bold text-slate-400 py-8 flex flex-col items-center gap-2">
                  <Clock size={24} className="text-slate-200" />
                  <span>ยังไม่มีประวัติการโทรสำหรับบริษัทนี้</span>
                </div>
              ) : (
                <div className="relative border-l border-slate-100 pl-4 ml-2 flex flex-col gap-6">
                  {fullHistory.map((record: any) => (
                    <div key={record.id} className="relative flex flex-col gap-1">
                      <span className={`absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full border-2 border-white ${
                        record.callStatus === "รับสาย" ? "bg-emerald-500" : "bg-rose-400"
                      }`} />
                      
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black text-slate-400">
                          {new Date(record.createdAt).toLocaleDateString("th-TH", {
                            day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit"
                          })} น.
                        </span>
                        <span className={`text-[8px] font-black px-1.5 py-0.5 rounded ${
                          record.callStatus === "รับสาย"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-100"
                            : "bg-rose-50 text-rose-700 border border-rose-100"
                        }`}>
                          {record.callStatus}
                        </span>
                        {onEditRecord && (
                          <button
                            type="button"
                            onClick={() => onEditRecord(record)}
                            className="ml-auto text-[10px] flex items-center gap-1 text-blue-600 hover:text-blue-800 bg-blue-50 px-2 py-0.5 rounded-md transition-colors"
                          >
                            <Edit2 size={10} /> แก้ไข
                          </button>
                        )}
                      </div>

                      {record.callOutcome && (
                        <p className="text-[10px] font-bold text-amber-600">
                          ผลลัพธ์: {record.callOutcome}
                        </p>
                      )}

                      <p className="text-xs font-semibold text-slate-600 leading-relaxed bg-slate-50 p-2 rounded-xl border border-slate-100 mt-1">
                        {record.conversationSummary || "-"}
                      </p>

                      <span className="text-[9px] font-bold text-slate-400 self-end mt-0.5">
                        โดย: {record.user?.fullName || "ไม่ระบุพนักงาน"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
          
          <Card title="ข้อมูลผู้ติดต่อ (Contacts)">
            <div className="flex-1 overflow-y-auto max-h-[300px] pr-2 flex flex-col gap-3 custom-scrollbar">
              {fullContacts.length === 0 ? (
                <div className="text-center text-xs font-bold text-slate-400 py-8 flex flex-col items-center gap-2">
                  <Phone size={24} className="text-slate-200" />
                  <span>ยังไม่มีผู้ติดต่อสำหรับบริษัทนี้</span>
                </div>
              ) : (
                fullContacts.map((contact: any) => (
                  <div key={contact.id} className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex flex-col gap-1">
                    <span className="text-sm font-bold text-slate-800">{contact.contactName}</span>
                    <span className="text-xs font-medium text-slate-500 flex items-center gap-2">
                      <Phone size={12} /> {contact.mobilePhone || 'ไม่มีเบอร์โทร'}
                    </span>
                    {contact.email && (
                      <span className="text-xs text-slate-400 mt-1">{contact.email}</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {formData.marketingLeadId && (
        <input type="hidden" name="marketingLeadId" value={formData.marketingLeadId} />
      )}
    </form>
  );
}
