#include <cmath>
#include <vector>
#include <cstdio>
#include <random>
#include <algorithm>
using namespace std;
struct V {
 float x,y,z;
 V operator*(float t)const{return {x*t,y*t,z*t};}
 V operator+(V w)const{return {x+w.x,y+w.y,z+w.z};}
 float dot(V w)const{return x*w.x+y*w.y+z*w.z;}
};
struct Cell{V u;float f;};
Cell field[160][160][96];
bool dir(V p,V ref,V& d){
 int i=(int)p.x,j=(int)p.y,k=(int)p.z;
 if(i<1||i>158||j<1||j>158||k<0||k>94||p.z<0)return false;
 float a=p.x-i,b=p.y-j,c=p.z-k,f=0;
 V v={0,0,0};
 for(int x=0;x<2;x++)for(int y=0;y<2;y++)for(int z=0;z<2;z++){
  auto h=field[i+x][j+y][k+z];
  float wt=(x?a:1-a)*(y?b:1-b)*(z?c:1-c)*h.f; f+=wt;
  v=v+h.u*(ref.dot(h.u)<0?-wt:wt);
 }
 if(f<.20f||v.dot(v)<.55f*f*f)return false;
 d=v*(1.f/sqrtf(v.dot(v)));return d.dot(ref)>.8660254f;
}
vector<V> trace(V p,V u){
 vector<V> t;
 for(int n=0;n<280;n++){
  V a,b;if(!dir(p,u,a)||!dir(p+a*.25f,a,b)||b.dot(u)<.8660254f)break;
  p=p+b*.5f;u=b;t.push_back(p);
 }
 return t;
}
int main(){
 auto in=fopen("field.bin","rb");fread(field,1,sizeof(field),in);fclose(in);
 auto out=fopen("tracks.bin","wb");mt19937 rng(382);uniform_real_distribution<float> rnd(-.45,.45);
 int count=0;
 for(int i=0;i<160;i++)for(int j=0;j<160;j++)for(int k=0;k<96;k++){
 auto s=field[i][j][k];if(s.f<.34f)continue;
 V p={i+rnd(rng),j+rnd(rng),k+rnd(rng)};
 auto l=trace(p,s.u*(-1)),r=trace(p,s.u);
 int len=l.size()+r.size()+1;
 if(len<41||len>281)continue;
 reverse(l.begin(),l.end());l.push_back(p);l.insert(l.end(),r.begin(),r.end());
 fwrite(&len,4,1,out);fwrite(l.data(),12,len,out);count++;
 }
 fclose(out);printf("%d tracts\n",count);
}
